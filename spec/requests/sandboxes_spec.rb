# frozen_string_literal: true

require "rails_helper"

RSpec.describe "Sandboxes", type: :request do
  let(:settings) { Handrails.config.sandbox }
  let(:events) { [] }
  let(:json) { { "Content-Type" => "application/json", "Accept" => "application/json" } }

  before do
    Rails.cache.clear
    Handrails::Sandboxes.reset!
    settings.on_event = ->(name, props) { events << [name, props] }
  end

  after do
    settings.on_event = nil
    settings.on_email_link = nil
  end

  def claim(params = { demo: "care", visitor_id: "v1", time_zone: "America/Chicago" })
    post "/handrails/sandboxes", params: params.to_json, headers: json
  end

  def as_visitor(sandbox)
    auth_json_headers(sandbox.user, sandbox.container)
  end

  describe "POST /sandboxes" do
    it "hands over a warm sandbox, signs the visitor in, tops the pool up, and reports no account or user id" do
      warm = Handrails::Sandbox.build!

      expect { claim }.to have_enqueued_job(Handrails::SandboxBuildJob).exactly(settings.pool_min).times

      expect(response).to have_http_status(:created)
      body = response.parsed_body["sandbox"]
      expect(body).to include("id" => warm.id, "status" => "ready", "demo" => "care", "time_zone" => "America/Chicago")
      expect(response.headers["X-Signed-In-As"]).to eq(warm.user_id.to_s)
      expect(events).to eq([["demo.launched",
                             { sandbox_id: warm.id, demo: "care", visitor_id: "v1", from_pool: true }]])
    end

    it "with the pool empty, makes the account at once and signs the visitor in" do
      expect { claim }.to have_enqueued_job(Handrails::SandboxBuildJob).at_least(:once)

      sandbox = Handrails::Sandbox.last
      expect(response.parsed_body["sandbox"]).to include("id" => sandbox.id, "status" => "building")
      expect(response.headers["X-Signed-In-As"]).to eq(sandbox.user_id.to_s)
      expect(Handrails::SandboxBuildJob).to have_been_enqueued.with(sandbox.id)
    end

    it "with the pool empty, loads the visitor's data in the job" do
      claim
      sandbox = Handrails::Sandbox.last
      Handrails::SandboxBuildJob.perform_now(sandbox.id)
      expect(sandbox.reload).to have_attributes(status: "claimed")
      expect(sandbox.ready?).to be(true)
      expect(Person.where(account_id: sandbox.container_id).count).to eq(2)
    end

    it "limits how many one visitor address can claim" do
      settings.rate_limit[:to].times { claim }
      expect(response).to have_http_status(:created)
      claim
      expect(response).to have_http_status(:too_many_requests)
    end

    it "is off until the app sets create_account and sign_in" do
      original = settings.sign_in
      settings.sign_in = nil
      claim
      expect(response).to have_http_status(:not_found)
    ensure
      settings.sign_in = original
    end
  end

  describe "the visitor's sandbox" do
    let!(:sandbox) do
      Handrails::Sandbox.build!
      Handrails::Sandbox.claim(fingerprint: Handrails::SandboxData.new.fingerprint, time_zone: "UTC")
    end

    it "shows the banner's facts" do
      get "/handrails/sandbox", headers: as_visitor(sandbox)
      expect(response.parsed_body["sandbox"]).to include("id" => sandbox.id, "status" => "ready",
                                                         "max_keep_date" => 7.days.from_now.to_date.iso8601,
                                                         "email_link" => false)
    end

    it "keeps it to a chosen day, and refuses one past the cap" do
      day = 3.days.from_now.to_date.iso8601
      patch "/handrails/sandbox", params: { keep_until: day }.to_json, headers: as_visitor(sandbox)
      expect(response.parsed_body["sandbox"]["keep_until"]).to eq(day)

      patch "/handrails/sandbox", params: { keep_until: 30.days.from_now.to_date.iso8601 }.to_json,
                                  headers: as_visitor(sandbox)
      expect(response).to have_http_status(:unprocessable_content)
    end

    it "is not found for an ordinary account" do
      user = User.create!(name: "Member")
      account = Account.create!(name: "Real")
      Membership.create!(user: user, account: account)
      get "/handrails/sandbox", headers: auth_json_headers(user, account)
      expect(response).to have_http_status(:not_found)
    end

    it "emails a link back in through the app's hook" do
      sent = []
      settings.on_email_link = ->(box, email, url) { sent << [box.id, email, url] }

      post "/handrails/sandbox/email_link", params: { email: "not an email" }.to_json, headers: as_visitor(sandbox)
      expect(response).to have_http_status(:unprocessable_content)
      post "/handrails/sandbox/email_link", params: { email: "pat@example.com" }.to_json, headers: as_visitor(sandbox)
      expect(sent.map { |row| row.first(2) }).to eq([[sandbox.id, "pat@example.com"]])
      expect(events.last.first).to eq("demo.link_emailed")
    end

    it "signs the visitor in again from the emailed link, and refuses a forged one" do
      get "/handrails/sandboxes/open", params: { token: sandbox.link_token }
      expect(response).to redirect_to("/")
      expect(response.headers["X-Signed-In-As"]).to eq(sandbox.user_id.to_s)
      expect(events.last.first).to eq("demo.returned")

      get "/handrails/sandboxes/open", params: { token: "forged" }
      expect(response).to have_http_status(:not_found)
    end

    it "marks what the visitor creates through the app's own API, so it goes with the sandbox" do
      post "/api/goals", params: { name: "Mine" }.to_json, headers: as_visitor(sandbox)
      goal = Goal.find(response.parsed_body["id"])
      expect(sandbox.records.where(record_type: "Goal", record_id: goal.id)).to exist

      sandbox.reload.clean_up!
      expect(Goal.exists?(goal.id)).to be(false)
    end
  end

  it "marks nothing in an ordinary account" do
    user = User.create!(name: "Member")
    account = Account.create!(name: "Real")
    Membership.create!(user: user, account: account)
    post "/api/goals", params: { name: "Real work" }.to_json, headers: auth_json_headers(user, account)
    expect(Handrails::SandboxRecord.count).to eq(0)
  end
end
