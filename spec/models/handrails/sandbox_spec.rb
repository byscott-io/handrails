# frozen_string_literal: true

require "rails_helper"

RSpec.describe Handrails::Sandbox do
  let(:settings) { Handrails.config.sandbox }
  let(:fingerprint) { Handrails::SandboxData.new.fingerprint }

  before { Handrails::Sandboxes.reset! }

  describe ".build!" do
    it "makes the account and its data, ready for the pool" do
      sandbox = described_class.build!
      expect(sandbox).to have_attributes(status: "ready", fingerprint: fingerprint, claimed_at: nil)
      expect(sandbox.ready_at).to be_present
      expect(sandbox.build_seconds).to be >= 0
      expect(sandbox.container.name).to eq("Demo #{sandbox.id}")
    end

    it "marks every record the data created, but not the account and user" do
      marked = described_class.build!.records.pluck(:record_type).tally
      expect(marked).to eq("Tag" => 2, "Person" => 2, "Tagging" => 2, "Note" => 2, "Goal" => 1)
    end

    it "leaves no rows behind when the data file is broken, and is marked failed" do
      broken = Handrails::SandboxData.new(Tempfile.new(%w[bad .yml]).tap do |f|
        f.write("Tag:\n  - name: A\nPerson:\n  - name: B\n    tags: [missing]\n")
        f.close
      end.path)
      sandbox = described_class.create!(fingerprint: "x", build_started_at: Time.current)
      sandbox.create_account!

      expect { sandbox.load_data!(broken) }.to raise_error(Handrails::SandboxData::Error)
      expect(Tag.count).to eq(0)
      expect(sandbox.reload).to have_attributes(status: "failed", ready_at: nil)
      expect(sandbox.error).to include("tags names ref missing")
    end
  end

  describe ".claim" do
    it "hands each ready sandbox to one visitor only, and skips ones built from an older file" do
      stale = described_class.build!(fingerprint: "old")
      first = described_class.build!

      got = described_class.claim(fingerprint: fingerprint, demo: "care", visitor_id: "v1",
                                  time_zone: "America/Chicago")
      expect(got).to eq(first)
      expect(got).to have_attributes(status: "claimed", demo: "care", visitor_id: "v1", time_zone: "America/Chicago")
      expect(described_class.claim(fingerprint: fingerprint)).to be_nil
      expect(stale.reload.status).to eq("ready")
    end
  end

  describe ".claim, racing another visitor" do
    it "moves on when someone else took the sandbox first" do
      first = described_class.build!
      second = described_class.build!
      allow(described_class).to receive(:candidate_ids).and_wrap_original do |original, fp|
        ids = original.call(fp)
        described_class.where(id: first.id).update_all(status: "claimed") # rubocop:disable Rails/SkipsModelValidations
        ids
      end

      expect(described_class.claim(fingerprint: fingerprint)).to eq(second)
    end
  end

  describe "expiry" do
    let(:zone) { "America/Chicago" }
    let(:opened) { Time.zone.parse("2027-01-10 15:00 UTC") } # 9am in Chicago

    def claimed_at(time)
      travel_to(time) do
        described_class.build!
        described_class.claim(fingerprint: fingerprint, time_zone: zone)
      end
    end

    it "lasts until midnight tonight in the visitor's time zone" do
      sandbox = claimed_at(opened)
      expect(sandbox.expires_at).to be_within(1.second).of(ActiveSupport::TimeZone[zone].parse("2027-01-10").end_of_day)
    end

    it "never ends sooner than idle_grace after the last visit" do
      late = ActiveSupport::TimeZone[zone].parse("2027-01-10 23:50")
      sandbox = claimed_at(late)
      expect(sandbox.expires_at).to eq(late + settings.idle_grace)
    end

    it "keeps to the day the visitor chooses, up to max_days after opening" do
      sandbox = claimed_at(opened)
      travel_to(opened + 1.hour) do
        sandbox.keep_until!("2027-01-12")
        expect(sandbox.reload.expires_at).to be_within(1.second).of(ActiveSupport::TimeZone[zone].parse("2027-01-12").end_of_day)
        sandbox.keep_until!("2027-01-17")
        expect(sandbox.reload.expires_at).to eq(opened + 7.days) # the cap wins over the 17th's midnight
        expect { sandbox.keep_until!("2027-01-18") }.to raise_error(ArgumentError)
        expect { sandbox.keep_until!("2027-01-09") }.to raise_error(ArgumentError)
      end
    end

    it "writes a visit at most every touch_every" do
      sandbox = claimed_at(opened)
      travel_to(opened + 1.minute) { expect(sandbox.touch_access!).to be(false) }
      travel_to(opened + 6.minutes) { expect(sandbox.touch_access!).to be(true) }
      expect(sandbox.reload.last_seen_at).to eq(opened + 6.minutes)
    end
  end

  describe "#clean_up!" do
    let(:sandbox) do
      described_class.build!
      described_class.claim(fingerprint: fingerprint, visitor_id: "v9")
    end

    it "deletes what the data and the visitor created, then the account and user" do
      account = sandbox.container
      Handrails::Sandboxes.within(sandbox) { Goal.create!(name: "The visitor's own", account: account) }

      sandbox.clean_up!

      expect([Tag, Person, Tagging, Note, Goal].sum(&:count)).to eq(0)
      expect([Account.exists?(account.id), User.exists?(sandbox.user_id)]).to eq([false, false])
      expect(sandbox.records.count).to eq(0)
      expect(sandbox.status).to eq("expired")
    end

    it "reports demo.expired once, with no account or user id" do
      events = []
      settings.on_event = ->(name, props) { events << [name, props] }
      sandbox.clean_up!
      expect(events).to eq([["demo.expired", { sandbox_id: sandbox.id, visitor_id: "v9" }]])
    ensure
      settings.on_event = nil
    end
  end

  describe "the pool" do
    it "tops up to the floor, counting what is already building, and grows with claims" do
      expect { Handrails::Sandboxes.refill! }.to have_enqueued_job(Handrails::SandboxBuildJob).exactly(settings.pool_min).times
      described_class.create!(status: "building", fingerprint: fingerprint, build_started_at: Time.current)
      expect(Handrails::Sandboxes.refill!).to eq(settings.pool_min - 1)

      now = Time.current
      40.times do
        described_class.create!(status: "expired", fingerprint: "f", claimed_at: now - 10.minutes, build_seconds: 90)
      end
      # 40 claims in the hour, 90s to build: 40 * 90 * 2 / 3600 = 2 more.
      expect(Handrails::Sandboxes.target_size(now)).to eq(settings.pool_min + 2)
    end

    it "sweeps expired sandboxes and unclaimed ones from an older file" do
      expired = described_class.build!
      described_class.claim(fingerprint: fingerprint)
      expired.update!(expires_at: 1.minute.ago)
      stale = described_class.build!(fingerprint: "old")
      fresh = described_class.build!

      result = Handrails::Sandboxes.sweep!

      expect(result[:cleaned]).to eq(2)
      expect([expired, stale, fresh].map { |s| s.reload.status }).to eq(%w[expired expired ready])
    end

    it "carries on sweeping, and refills, when one sandbox cannot be cleaned up" do
      stuck = described_class.build!
      described_class.claim(fingerprint: fingerprint)
      stuck.update!(expires_at: 1.minute.ago)
      other = described_class.build!
      described_class.claim(fingerprint: fingerprint)
      other.update!(expires_at: 1.minute.ago)
      delete = settings.destroy_account
      allow(settings).to receive(:destroy_account).and_return(lambda do |user, container|
        raise ActiveRecord::InvalidForeignKey, "still referenced" if user&.id == stuck.user_id

        delete.call(user, container)
      end)

      result = nil
      expect { result = Handrails::Sandboxes.sweep! }.to have_enqueued_job(Handrails::SandboxBuildJob).at_least(:once)

      expect(result[:cleaned]).to eq(1)
      expect([stuck, other].map { |s| s.reload.status }).to eq(%w[claimed expired])
    end
  end
end
