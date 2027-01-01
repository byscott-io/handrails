# frozen_string_literal: true

module Handrails
  # A throwaway demo account (docs/SANDBOXES.md).
  #
  #   building -> ready -> claimed -> expired
  #          \-> failed
  #
  # The warm pool holds ready ones, built ahead from the demo data, so a
  # visitor is in at once. A claimed sandbox belongs to one visitor and
  # lives until midnight (their time) on the day they choose, today unless
  # they pick another, but never less than idle_grace after they last used
  # it and never more than max_days after they opened it. Then every record
  # it created is deleted, newest first, and its account with them.
  class Sandbox < Handrails::ApplicationRecord
    self.table_name = "handrails_sandboxes"

    STATUSES = %w[building ready claimed expired failed].freeze

    has_many :records, class_name: "Handrails::SandboxRecord", dependent: :delete_all

    validates :status, inclusion: { in: STATUSES }

    scope :ready, -> { where(status: "ready") }
    scope :building, -> { where(status: "building") }
    scope :claimed, -> { where(status: "claimed") }
    scope :live, -> { where(status: %w[building ready claimed]) }

    def self.settings = Handrails.config.sandbox

    # Builds a sandbox for the pool: the account, then its data.
    def self.build!(fingerprint: Handrails::SandboxData.new.fingerprint)
      sandbox = create!(status: "building", fingerprint: fingerprint, build_started_at: Time.current)
      sandbox.create_account!
      sandbox.load_data!
      sandbox
    end

    # Takes a ready sandbox from the pool for one visitor, or nil when the
    # pool has none. Two visitors can never get the same one: the claim is a
    # conditional update, and a lost race moves on to the next.
    def self.claim(fingerprint:, **visitor)
      candidate_ids(fingerprint).each do |id|
        now = Time.current
        won = where(id: id, status: "ready").update_all(status: "claimed", claimed_at: now, last_seen_at: now) # rubocop:disable Rails/SkipsModelValidations
        next unless won == 1

        sandbox = find(id)
        sandbox.assign_visitor(**visitor)
        return sandbox
      end
      nil
    end

    def self.candidate_ids(fingerprint)
      ready.where(fingerprint: fingerprint).order(:id).limit(5).pluck(:id)
    end

    # With the pool empty: an account at once, so the visitor can be signed
    # in and see the app, and its data in a job. The browser waits for ready.
    def self.start_for_visitor!(fingerprint:, **visitor)
      now = Time.current
      sandbox = create!(status: "building", fingerprint: fingerprint, build_started_at: now,
                        claimed_at: now, last_seen_at: now)
      sandbox.create_account!
      sandbox.assign_visitor(**visitor)
      sandbox
    end

    def self.find_for(container)
      container && find_by(container_id: container.id)
    end

    def user = user_id && user_type&.safe_constantize&.find_by(id: user_id)
    def container = container_id && container_type&.safe_constantize&.find_by(id: container_id)

    def claimed? = claimed_at.present?
    def ready? = ready_at.present? && status.in?(%w[ready claimed])

    def create_account!
      made = self.class.settings.create_account.call(self)
      user = made.fetch(:user)
      container = made.fetch(:container)
      update!(user_type: user.class.name, user_id: user.id,
              container_type: container.class.name, container_id: container.id)
    rescue StandardError => e
      fail!(e)
      raise
    end

    # Loads the demo data inside the account, marking every record it
    # creates. All or nothing: a broken data file leaves no rows behind.
    def load_data!(data = Handrails::SandboxData.new)
      Handrails::Sandboxes.within(self) do
        self.class.transaction { data.load!(container: container, user: user) }
      end
      now = Time.current
      update!(status: claimed? ? "claimed" : "ready", ready_at: now,
              build_seconds: build_started_at ? (now - build_started_at) : nil)
    rescue StandardError => e
      fail!(e)
      raise
    end

    def assign_visitor(demo: nil, visitor_id: nil, time_zone: nil)
      self.demo = demo.presence
      self.visitor_id = visitor_id.presence
      self.time_zone = time_zone if zone_for(time_zone)
      self.expires_at = compute_expires_at
      save!
    end

    def zone
      zone_for(time_zone) || Time.zone
    end

    # The latest day a visitor may keep it to.
    def max_keep_date
      ((claimed_at || Time.current) + self.class.settings.max_days.days).in_time_zone(zone).to_date
    end

    def keep_until!(date)
      date = Date.parse(date.to_s)
      today = Time.current.in_time_zone(zone).to_date
      raise ArgumentError, "before today" if date < today
      raise ArgumentError, "after #{max_keep_date}" if date > max_keep_date

      self.keep_until = date
      self.expires_at = compute_expires_at
      save!
    end

    # Notes a visit: written at most every touch_every, and it moves the
    # expiry out when idle_grace would outlast the chosen day.
    def touch_access!(now = Time.current)
      return false unless status == "claimed" || (status == "building" && claimed?)
      return false if last_seen_at && last_seen_at > now - self.class.settings.touch_every

      self.last_seen_at = now
      self.expires_at = compute_expires_at(now)
      save!
    end

    def compute_expires_at(now = Time.current)
      settings = self.class.settings
      day = keep_until || now.in_time_zone(zone).to_date
      chosen = day.in_time_zone(zone).end_of_day
      idle = (last_seen_at || now) + settings.idle_grace
      cap = (claimed_at || now) + settings.max_days.days
      [chosen, idle].max.clamp(..cap)
    end

    def expired?(now = Time.current)
      expires_at.present? && expires_at <= now
    end

    # Deletes every record the sandbox created, newest first so a child goes
    # before its parent, then its account and user. A record already gone
    # (destroyed with a parent) is skipped.
    def clean_up!
      records.order(id: :desc).each do |row|
        record = row.record_type.safe_constantize&.find_by(id: row.record_id)
        record&.destroy
      rescue StandardError => e
        Rails.logger.warn("[Handrails::Sandbox] #{id}: could not delete " \
                          "#{row.record_type}##{row.record_id}: #{e.message}")
      end
      records.delete_all
      self.class.settings.destroy_account&.call(user, container) if user_id || container_id
      update!(status: status == "failed" ? "failed" : "expired", expires_at: expires_at || Time.current)
      Handrails::Sandboxes.event("demo.expired", self) if claimed?
    end

    # What the banner shows.
    def summary
      { id: id, status: ready? ? "ready" : status, demo: demo, expires_at: expires_at&.iso8601,
        keep_until: keep_until&.iso8601, max_keep_date: max_keep_date.iso8601,
        time_zone: zone.tzinfo.name, email_link: Handrails.config.sandbox.on_email_link.present? }
    end

    # A signed, expiring token for the emailed link back in.
    def link_token
      self.class.verifier.generate(id, purpose: :handrails_sandbox, expires_at: expires_at)
    end

    def self.from_link_token(token)
      id = verifier.verified(token.to_s, purpose: :handrails_sandbox)
      id && claimed.find_by(id: id)
    end

    def self.verifier
      Rails.application.message_verifier("handrails_sandbox")
    end

    private

    def fail!(error)
      update_columns(status: "failed", error: "#{error.class}: #{error.message}".first(2000)) if persisted? # rubocop:disable Rails/SkipsModelValidations
    end

    def zone_for(name)
      name.present? && ActiveSupport::TimeZone[name.to_s]
    end
  end
end
