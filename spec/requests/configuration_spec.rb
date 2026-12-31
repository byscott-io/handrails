# frozen_string_literal: true

require "rails_helper"

# What a host app sets: the header's name, and who is signed in. The engine
# must use the app's choices, not its own defaults.
RSpec.describe "Configuration", type: :request do
  let(:account) { Account.create!(name: "An account") }
  let(:user) { User.create!(name: "Someone").tap { |u| Membership.create!(user: u, account: account) } }
  let(:headers) { auth_json_headers(user, account) }

  after do
    Handrails.config.header = "X-Handrails-Tour"
    Handrails.config.current_user = -> { current_user }
    Handrails::Tours.reset!
  end

  def make_goal(extra)
    post "/api/goals", params: { name: "Grow" }.to_json, headers: headers.merge(extra)
    expect(response).to have_http_status(:created)
  end

  it "marks records by the header the app names, and ignores the default one then" do
    Handrails.config.header = "X-My-Tour"
    make_goal("X-Handrails-Tour" => "run-abc123; mode=demo; tour=goals")
    expect(Handrails::TourRecord.count).to eq(0)

    make_goal("X-My-Tour" => "run-abc123; mode=demo; tour=goals")
    expect(Handrails::TourRecord.sole).to have_attributes(run_id: "run-abc123", user_id: user.id,
                                                          container_id: account.id)
  end

  it "never marks its own bookkeeping" do
    make_goal("X-Handrails-Tour" => "run-abc123; mode=demo; tour=goals")
    expect(Handrails::TourRecord.pluck(:record_type)).to eq(["Goal"])
  end

  it "asks the app who is signed in" do
    Handrails.config.current_user = -> {}
    get "/handrails/tours", headers: headers
    expect(response).to have_http_status(:unauthorized)
    expect(response.parsed_body["error"]).to eq("Sign in to see guided tours")
  end

  it "has defaults that need no setup" do
    defaults = Handrails::Configuration.new
    expect(defaults).to have_attributes(header: "X-Handrails-Tour", parent_controller: "ActionController::Base",
                                        source_path: "config/tours.yml")
    expect(defaults.narration_text.call("handrails.errors.not_allowed", nil)).to eq("You cannot delete this one")
  end
end
