# frozen_string_literal: true

module Handrails
  # Marking what a guided tour created or changed (docs/TOURS.md), so the
  # person can keep, delete or put it back afterwards: demo records usually
  # go, hands-on records are usually real work and stay.
  #
  # While a tour runs, the browser sends the tour header (config.header,
  # X-Handrails-Tour unless the app names its own) on every
  # same-origin request (src/tours/requests.js). After authentication,
  # begin_request reads it into Current, together with the signed-in user and
  # container, and every record created in that request gets a tour_records
  # row (Capture, an after_create_commit on every model). A record that was
  # already there and is changed gets one too, holding its values from before
  # the tour (after_update_commit), once the table has the kind and previous
  # columns. The user and
  # container come from authentication, never from the header, so a forged
  # header can only mark the sender's own records in their own account.
  module Tours
    MODES = %w[hands_on demo].freeze
    RUN_ID = /\A[\w-]{6,64}\z/
    TOUR_KEY = /\A[\w.-]{1,100}\z/

    # Framework bookkeeping: created as a side effect of any request, never
    # something a tour taught. An app adds its own in config.capture_exclude.
    ALWAYS_EXCLUDED = [
      /\AActive(Storage|Record|Job)::/, /\AActionText::/, /\AActionMailbox::/,
      /\ASolid(Queue|Cache|Cable)::/, /\AHandrails::/
    ].freeze

    class Current < ActiveSupport::CurrentAttributes
      attribute :run_id, :mode, :tour_key, :user, :container
    end

    class << self
      # "<run id>; mode=demo; tour=goals" -> { run_id:, mode:, tour_key: }, or
      # nil when absent or malformed.
      def parse(value)
        return nil if value.blank?

        run_id, *pairs = value.to_s.split(";").map(&:strip)
        attrs = pairs.to_h { |pair| pair.split("=", 2).map(&:strip) }
        mode = attrs["mode"]
        tour_key = attrs["tour"]
        return nil unless run_id.to_s.match?(RUN_ID) && MODES.include?(mode) && tour_key.to_s.match?(TOUR_KEY)

        { run_id: run_id, mode: mode, tour_key: tour_key }
      end

      # Call once the request is authenticated, from a before_action that
      # runs after the app's own (Handrails::Tracking does).
      def begin_request(request, user:, container: nil)
        run = parse(request.headers[Handrails.config.header])
        return unless run && user && enabled?

        Current.run_id = run[:run_id]
        Current.mode = run[:mode]
        Current.tour_key = run[:tour_key]
        Current.user = user
        Current.container = container
      end

      def active?
        Current.run_id.present? && Current.user.present?
      end

      def enabled?
        return @enabled unless @enabled.nil?

        @enabled = Handrails::TourRecord.table_exists?
      rescue StandardError
        false
      end

      # Marking changes needs the second migration (kind, previous).
      def updates_enabled?
        return @updates_enabled unless @updates_enabled.nil?

        @updates_enabled = enabled? && Handrails::TourRecord.column_names.include?("kind")
      rescue StandardError
        false
      end

      # Tests, and a migration run in the same process.
      def reset!
        @enabled = nil
        @updates_enabled = nil
        Handrails::TourRecord.reset_column_information
      end

      def excluded?(record)
        name = record.class.name.to_s
        return true if name.blank?

        (ALWAYS_EXCLUDED + Array(Handrails.config.capture_exclude)).any? do |rule|
          rule.is_a?(Regexp) ? rule.match?(name) : rule.to_s == name
        end
      end

      def capture(record)
        return unless active?
        return if excluded?(record)

        attrs = row_attributes(record)
        attrs[:kind] = "created" if updates_enabled?
        Handrails::TourRecord.create!(attrs)
      rescue StandardError => e
        # Marking is a convenience; it must never fail the request that made
        # the record.
        Rails.logger.warn("[Handrails::Tours] could not mark #{record.class.name}##{record.id}: #{e.message}")
      end

      def row_attributes(record)
        {
          user_id: Current.user.id,
          container_id: Current.container&.id,
          record_type: record.class.polymorphic_name,
          record_id: record.id,
          run_id: Current.run_id,
          tour_key: Current.tour_key,
          mode: Current.mode
        }
      end

      def label_for(record)
        custom = Handrails.config.label&.call(record)
        return custom if custom.present?

        %i[tour_label name title display_name label subject].each do |attr|
          value = record.try(attr)
          return value.to_s if value.present?
        end
        "#{record.model_name.human} ##{record.id}"
      end

      def can_destroy?(user, record)
        rule = Handrails.config.can_destroy
        rule ? rule.call(user, record) : true
      end

      def can_revert?(user, record)
        rule = Handrails.config.can_revert
        rule ? rule.call(user, record) : true
      end
    end

    # Included into ActiveRecord::Base by the engine. A no-op unless a tour
    # header arrived on this request.
    module Capture
      extend ActiveSupport::Concern

      included do
        after_create_commit :handrails_mark_tour_record
        after_update_commit :handrails_mark_tour_change
      end

      private

      def handrails_mark_tour_record
        Handrails::Tours.capture(self) if Handrails::Tours::Current.run_id
      end

      def handrails_mark_tour_change
        Handrails::TourChanges.capture(self) if Handrails::Tours::Current.run_id
      end
    end
  end
end
