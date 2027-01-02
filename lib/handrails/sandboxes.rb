# frozen_string_literal: true

module Handrails
  # Sandboxes (docs/SANDBOXES.md): marking what is created in one, the warm
  # pool, and the demo.* events. The record itself is Handrails::Sandbox.
  module Sandboxes
    class Current < ActiveSupport::CurrentAttributes
      attribute :sandbox
    end

    class << self
      def settings = Handrails.config.sandbox

      def enabled?
        settings.enabled? && table?
      end

      def table?
        return @table unless @table.nil?

        @table = Handrails::Sandbox.table_exists?
      rescue StandardError
        false
      end

      def reset!
        @table = nil
      end

      # Runs the block with every record it creates marked as the sandbox's.
      def within(sandbox)
        before = Current.sandbox
        Current.sandbox = sandbox
        yield
      ensure
        Current.sandbox = before
      end

      # From Handrails::Tracking, after authentication: a request in a
      # sandbox account marks what it creates, and counts as a visit.
      def begin_request(container)
        return unless container && enabled? && settings.sandbox_container.call(container)

        sandbox = Handrails::Sandbox.find_for(container)
        return unless sandbox

        Current.sandbox = sandbox
        sandbox.touch_access!
      end

      def capture(record)
        sandbox = Current.sandbox
        return unless sandbox
        return if record.is_a?(Handrails::SandboxRecord) || record.is_a?(Handrails::Sandbox)

        Handrails::SandboxRecord.create!(sandbox_id: sandbox.id, record_type: record.class.polymorphic_name,
                                         record_id: record.id, created_at: Time.current)
      rescue StandardError => e
        Rails.logger.warn("[Handrails::Sandboxes] could not mark #{record.class.name}##{record.id}: #{e.message}")
      end

      # Never the sandbox's user or account id: analytics would count the
      # visitor as identified when they are not.
      def event(name, sandbox, **extra)
        settings.on_event&.call(name, { sandbox_id: sandbox.id, demo: sandbox.demo,
                                        visitor_id: sandbox.visitor_id }.merge(extra).compact)
      rescue StandardError => e
        Rails.logger.warn("[Handrails::Sandboxes] #{name} event failed: #{e.message}")
      end

      # How many ready sandboxes to keep: the floor, plus enough to cover the
      # last hour's claims over twice the time one takes to build.
      def target_size(now = Time.current)
        claims = Handrails::Sandbox.where(claimed_at: (now - 1.hour)..now).count
        build = Handrails::Sandbox.where.not(build_seconds: nil).order(id: :desc).limit(20).average(:build_seconds)
        extra = (claims * (build || 30).to_f * 2 / 3600).round
        (settings.pool_min + extra).clamp(0, settings.pool_max)
      end

      # Starts builds until ready plus building reaches the target. Unclaimed
      # sandboxes from an older data file or schema don't count; the sweep
      # removes them.
      def refill!(fingerprint: Handrails::SandboxData.new.fingerprint)
        return 0 unless enabled?

        supply = Handrails::Sandbox.where(status: %w[ready building], claimed_at: nil, fingerprint: fingerprint).count
        wanted = [target_size - supply, settings.pool_max - supply].min
        wanted.times { Handrails::SandboxBuildJob.perform_later }
        [wanted, 0].max
      end

      # Run every few minutes (Handrails::SandboxSweepJob): deletes expired
      # sandboxes, stale and failed ones, then tops up the pool.
      def sweep!(now = Time.current)
        fingerprint = Handrails::SandboxData.new.fingerprint
        cleaned = 0
        Handrails::Sandbox.claimed.where(expires_at: ..now).find_each do |sandbox|
          cleaned += 1 if clean_up_safely(sandbox)
        end
        Handrails::Sandbox.ready.where(claimed_at: nil).where.not(fingerprint: fingerprint).find_each do |sandbox|
          cleaned += 1 if clean_up_safely(sandbox)
        end
        # A build that died: failed, or stuck building for an hour.
        stuck = Handrails::Sandbox.where(status: "failed", ready_at: nil)
                                  .or(Handrails::Sandbox.building.where(build_started_at: ..(now - 1.hour)))
        stuck.where.not(container_id: nil).find_each do |sandbox|
          cleaned += 1 if clean_up_safely(sandbox)
        end
        # Keep a month of rows for the pool's sums; the data is long gone.
        Handrails::Sandbox.where(status: %w[expired failed], updated_at: ..(now - 30.days)).delete_all
        { cleaned: cleaned, building: refill!(fingerprint: fingerprint) }
      end

      # One sandbox that cannot be deleted (a row the app made outside a
      # request, say, still pointing at its user) must not stop the sweep: the
      # others would never expire and the pool would never refill. It is
      # reported and tried again next sweep.
      def clean_up_safely(sandbox)
        sandbox.clean_up!
        true
      rescue StandardError => e
        Rails.logger.error("[Handrails::Sandboxes] sandbox #{sandbox.id} not cleaned up: #{e.class}: #{e.message}")
        Rails.error.report(e, handled: true, context: { sandbox_id: sandbox.id })
        false
      end
    end

    # Included into ActiveRecord::Base by the engine. A no-op outside a
    # sandbox.
    module Capture
      extend ActiveSupport::Concern

      included do
        after_create_commit :handrails_mark_sandbox_record
      end

      private

      def handrails_mark_sandbox_record
        Handrails::Sandboxes.capture(self) if Handrails::Sandboxes::Current.sandbox
      end
    end
  end
end
