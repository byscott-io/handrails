# frozen_string_literal: true

require "rails_helper"

# Guided tours mark what a run created, so the person can keep
# it or delete it afterwards.
RSpec.describe "Tour records", type: :request do
  let(:org) { Account.create!(name: "An account") }
  let(:other_org) { Account.create!(name: "An account") }
  let(:user) { User.create!(name: "Someone") }
  let(:other_user) { User.create!(name: "Someone") }
  let(:headers) { auth_json_headers(user, org) }

  def tour_header(run_id = "run-abc123", mode: "demo", tour: "goals")
    { Handrails.config.header => "#{run_id}; mode=#{mode}; tour=#{tour}" }
  end

  def make_goal(name, extra = {})
    post "/api/goals", params: { name: name }.to_json, headers: headers.merge(extra)
    expect(response).to have_http_status(:created)
    Goal.find(response.parsed_body["id"])
  end

  before do
    Membership.create!(user: user, account: org)
    Membership.create!(user: other_user, account: org)
    Membership.create!(user: user, account: other_org)
    Handrails::Tours.reset!
  end

  after do
    Handrails.config.can_destroy = nil
    Handrails.config.can_revert = nil
  end

  def change_goal(goal, attrs, extra = {})
    patch "/api/goals/#{goal.id}", params: attrs.to_json, headers: headers.merge(extra)
    expect(response).to have_http_status(:ok)
    goal.reload
  end

  def existing_goal(name = "Quarterly target", status: "draft")
    Goal.create!(name: name, status: status, account_id: org.id)
  end

  describe "capture" do
    it "marks a record created during a tour, with its run, mode and account" do
      goal = make_goal("Grow revenue", tour_header)

      row = Handrails::TourRecord.sole
      expect(row).to have_attributes(record: goal, user_id: user.id, container_id: org.id,
                                     run_id: "run-abc123", mode: "demo", tour_key: "goals")
    end

    it "marks nothing without the header, or with a malformed one" do
      make_goal("Real work")
      make_goal("Odd", Handrails.config.header => "x; mode=sideways; tour=goals")
      make_goal("Odd too", Handrails.config.header => "run-abc123; mode=demo")

      expect(Handrails::TourRecord.count).to eq(0)
    end

    it "does not carry a run into the next request" do
      make_goal("In the tour", tour_header)
      make_goal("After it")

      expect(Handrails::TourRecord.pluck(:record_id)).to eq([Goal.find_by(name: "In the tour").id])
    end

    it "marks nothing when the table is not installed" do
      allow(Handrails::TourRecord).to receive(:table_exists?).and_return(false)
      Handrails::Tours.reset!

      make_goal("Grow revenue", tour_header)
      expect(Handrails::TourRecord.count).to eq(0)
    end

    it "skips models on the exclude list" do
      Handrails.config.capture_exclude = ["Goal"]
      make_goal("Grow revenue", tour_header)
      expect(Handrails::TourRecord.count).to eq(0)
    ensure
      Handrails.config.capture_exclude = []
    end
  end

  describe "capturing changes to records that were already there" do
    it "marks a change, with the values from before the tour" do
      goal = existing_goal
      change_goal(goal, { status: "live" }, tour_header)

      row = Handrails::TourRecord.sole
      expect(row).to have_attributes(record: goal, kind: "updated", previous: { "status" => "draft" },
                                     run_id: "run-abc123", mode: "demo", user_id: user.id, container_id: org.id)
    end

    it "keeps the first value of each field across several changes in a run" do
      goal = existing_goal
      change_goal(goal, { status: "live" }, tour_header)
      change_goal(goal, { status: "paused", name: "Renamed" }, tour_header)

      expect(Handrails::TourRecord.sole.previous).to eq("status" => "draft", "name" => "Quarterly target")
    end

    it "does not mark a change to a record the same run created, nor flag it as changed since" do
      goal = make_goal("New in the tour", tour_header)
      travel 5.seconds do
        change_goal(goal, { status: "live" }, tour_header)
      end

      row = Handrails::TourRecord.sole
      expect(row.kind).to eq("created")
      expect(row.changed_since?).to be(false)
    end

    it "never copies a filtered field (a token, a password) into the table" do
      allow(Rails.application.config).to receive(:filter_parameters).and_return([:token])
      goal = existing_goal
      change_goal(goal, { api_token: "tok-secret-1" }, tour_header)
      expect(Handrails::TourRecord.count).to eq(0)

      change_goal(goal, { api_token: "tok-secret-2", status: "live" }, tour_header)
      expect(Handrails::TourRecord.sole.previous).to eq("status" => "draft")
    end

    it "marks nothing without the header" do
      change_goal(existing_goal, { status: "live" })
      expect(Handrails::TourRecord.count).to eq(0)
    end

    it "still marks what a tour creates on a table from before changes were marked" do
      old_columns = Handrails::TourRecord.column_names - %w[kind previous]
      Handrails::Tours.reset!
      allow(Handrails::TourRecord).to receive(:column_names).and_return(old_columns)

      change_goal(existing_goal, { status: "live" }, tour_header)
      expect(Handrails::TourRecord.count).to eq(0)
      make_goal("Still marked", tour_header)
      expect(Handrails::TourRecord.count).to eq(1)
    end

    it "lists a change with each field before and now" do
      goal = existing_goal
      change_goal(goal, { status: "live" }, tour_header)

      get "/handrails/tour_records", headers: headers
      record = response.parsed_body["runs"].sole["records"].sole
      expect(record).to include("kind" => "updated", "label" => "Quarterly target",
                                "changes" => [{ "field" => "Status", "before" => "draft", "now" => "live" }])
    end
  end

  describe "GET /handrails/tour_records" do
    it "lists only the person's own runs in this account" do
      make_goal("Mine", tour_header("run-mine01"))
      Handrails::TourRecord.create!(user_id: other_user.id, container_id: org.id, record_type: "Goal",
                                    record_id: 999, run_id: "run-theirs", tour_key: "goals", mode: "demo")
      Handrails::TourRecord.create!(user_id: user.id, container_id: other_org.id, record_type: "Goal",
                                    record_id: 998, run_id: "run-elsewhere", tour_key: "goals", mode: "demo")

      get "/handrails/tour_records", headers: headers

      runs = response.parsed_body["runs"]
      expect(runs.pluck("run_id")).to eq(["run-mine01"])
      expect(runs.first["records"].sole).to include("label" => "Mine", "exists" => true, "changed_since" => false)
    end

    it "flags a record edited after the tour made it" do
      goal = make_goal("Mine", tour_header)
      goal.update!(name: "Mine, edited", updated_at: 1.minute.from_now)

      get "/handrails/tour_records", headers: headers
      expect(response.parsed_body["runs"].first["records"].sole["changed_since"]).to be(true)
    end
  end

  describe "POST /handrails/tour_records/resolve" do
    it "deletes the records asked for and only unmarks the ones kept" do
      gone = make_goal("Demo goal", tour_header)
      kept = make_goal("Keeper", tour_header)
      rows = Handrails::TourRecord.order(:id).to_a

      post "/handrails/tour_records/resolve", params: { delete: [rows[0].id], keep: [rows[1].id] }.to_json,
                                              headers: headers

      expect(response.parsed_body).to include("deleted" => [rows[0].id], "kept" => 1, "failed" => [])
      expect(Goal.exists?(gone.id)).to be(false)
      expect(Goal.exists?(kept.id)).to be(true)
      expect(Handrails::TourRecord.count).to eq(0)
    end

    it "keeps a record edited since the tour unless the undo is confirmed" do
      goal = make_goal("Mine", tour_header)
      goal.update!(name: "Mine, edited", updated_at: 1.minute.from_now)
      row = Handrails::TourRecord.sole

      post "/handrails/tour_records/resolve", params: { delete: [row.id] }.to_json, headers: headers
      expect(response.parsed_body["deleted"]).to eq([])
      expect(response.parsed_body["failed"].sole).to include("id" => row.id, "changed_since" => true)
      expect(Goal.exists?(goal.id)).to be(true)

      post "/handrails/tour_records/resolve", params: { delete: [row.id], confirmed: [row.id] }.to_json,
                                              headers: headers
      expect(response.parsed_body["deleted"]).to eq([row.id])
      expect(Goal.exists?(goal.id)).to be(false)
    end

    it "puts back a change edited again since the tour only when confirmed" do
      goal = existing_goal
      change_goal(goal, { status: "live" }, tour_header)
      goal.update!(name: "Renamed by hand", updated_at: 1.minute.from_now)
      row = Handrails::TourRecord.sole

      post "/handrails/tour_records/resolve", params: { revert: [row.id] }.to_json, headers: headers
      expect(response.parsed_body["failed"].sole).to include("id" => row.id, "changed_since" => true)
      expect(goal.reload.status).to eq("live")

      post "/handrails/tour_records/resolve", params: { revert: [row.id], confirmed: [row.id] }.to_json,
                                              headers: headers
      expect(response.parsed_body["reverted"]).to eq([row.id])
      expect(goal.reload.status).to eq("draft")
    end

    it "never touches another person's rows" do
      goal = make_goal("Theirs", tour_header)
      row = Handrails::TourRecord.sole
      row.update!(user_id: other_user.id)

      post "/handrails/tour_records/resolve", params: { delete: [row.id] }.to_json, headers: headers

      expect(response.parsed_body["deleted"]).to eq([])
      expect(Goal.exists?(goal.id)).to be(true)
    end

    it "refuses a delete the app's rule forbids, and keeps the row" do
      Handrails.config.can_destroy = ->(_user, record) { record.name != "Protected" }
      goal = make_goal("Protected", tour_header)
      row = Handrails::TourRecord.sole

      post "/handrails/tour_records/resolve", params: { delete: [row.id] }.to_json, headers: headers

      expect(response.parsed_body["failed"].sole["id"]).to eq(row.id)
      expect(Goal.exists?(goal.id)).to be(true)
      expect(Handrails::TourRecord.exists?(row.id)).to be(true)
    end

    it "puts back what the tour changed, through the record's own update" do
      goal = existing_goal
      change_goal(goal, { status: "live", name: "Renamed" }, tour_header)
      row = Handrails::TourRecord.sole

      post "/handrails/tour_records/resolve", params: { revert: [row.id] }.to_json, headers: headers

      expect(response.parsed_body).to include("reverted" => [row.id], "failed" => [])
      expect(goal.reload).to have_attributes(status: "draft", name: "Quarterly target")
      expect(Handrails::TourRecord.count).to eq(0)
    end

    it "never deletes a record that was there before the tour, nor puts back a created one" do
      goal = existing_goal
      change_goal(goal, { status: "live" }, tour_header)
      made = make_goal("Made in the tour", tour_header)
      changed_row = Handrails::TourRecord.find_by!(kind: "updated")
      created_row = Handrails::TourRecord.find_by!(kind: "created")

      post "/handrails/tour_records/resolve", params: { delete: [changed_row.id], revert: [created_row.id] }.to_json,
                                              headers: headers

      expect(response.parsed_body["failed"].pluck("id")).to contain_exactly(changed_row.id, created_row.id)
      expect(Goal.exists?(goal.id)).to be(true)
      expect(goal.reload.status).to eq("live")
      expect(Goal.exists?(made.id)).to be(true)
    end

    it "refuses a put-back the app's rule forbids, and keeps the row" do
      Handrails.config.can_revert = ->(_user, _record) { false }
      goal = existing_goal
      change_goal(goal, { status: "live" }, tour_header)
      row = Handrails::TourRecord.sole

      post "/handrails/tour_records/resolve", params: { revert: [row.id] }.to_json, headers: headers

      expect(response.parsed_body["failed"].sole["id"]).to eq(row.id)
      expect(goal.reload.status).to eq("live")
      expect(Handrails::TourRecord.exists?(row.id)).to be(true)
    end

    it "reports a put-back the record's validations refuse" do
      goal = existing_goal
      change_goal(goal, { status: "live" }, tour_header)
      row = Handrails::TourRecord.sole
      row.update!(previous: { "name" => "" })

      post "/handrails/tour_records/resolve", params: { revert: [row.id] }.to_json, headers: headers

      expect(response.parsed_body["failed"].sole["error"]).to include("Name")
      expect(goal.reload.name).to eq("Quarterly target")
    end

    it "drops the row of a record that is already gone" do
      goal = make_goal("Gone already", tour_header)
      row = Handrails::TourRecord.sole
      goal.delete

      post "/handrails/tour_records/resolve", params: { delete: [row.id] }.to_json, headers: headers

      expect(response.parsed_body["deleted"]).to eq([row.id])
      expect(Handrails::TourRecord.count).to eq(0)
    end
  end

  describe "Handrails::Tours.parse" do
    it "reads the header the browser sends" do
      expect(Handrails::Tours.parse("run-abc123; mode=hands_on; tour=goals.basics"))
        .to eq(run_id: "run-abc123", mode: "hands_on", tour_key: "goals.basics")
    end

    it "rejects anything else" do
      ["", "short; mode=demo; tour=g", "run-abc123; mode=demo; tour=<script>", "run-abc123; tour=goals"].each do |v|
        expect(Handrails::Tours.parse(v)).to be_nil, v
      end
    end
  end
end
