# frozen_string_literal: true

require "rails_helper"

# Guided tours as data: seeded from an array of definitions, served to each
# person filtered by their roles.
RSpec.describe "Tours as data", type: :request do
  let(:org) { Account.create!(name: "An account") }
  let(:user) { User.create!(name: "Someone") }
  let(:headers) { auth_json_headers(user, org) }

  def definitions
    [
      {
        "key" => "file_issue", "title" => "handrails.errors.not_allowed", "modes" => ["hands_on"],
        "steps" => [
          { "id" => "welcome", "title" => "handrails.errors.not_deleted", "placement" => "center" },
          { "id" => "settings", "roles" => ["admin"], "target" => { "tour" => "settings" },
            "route" => "/app/settings" },
          { "id" => "row", "target" => { "tour" => "row", "id" => "{{issueId}}" }, "resumeFrom" => "welcome" }
        ]
      },
      { "key" => "billing", "title" => "handrails.errors.not_allowed", "roles" => %w[owner],
        "steps" => [{ "id" => "only", "title" => "handrails.errors.not_deleted" }] },
      { "key" => "deacons", "title" => "handrails.errors.not_allowed", "roles" => %w[deacon],
        "steps" => [{ "id" => "only", "title" => "handrails.errors.not_deleted" }] }
    ]
  end

  def tours_for(role)
    Membership.create!(user: user, account: org, role: role)
    get "/handrails/tours", headers: headers
    expect(response).to have_http_status(:ok)
    response.parsed_body["tours"]
  end

  after { Handrails.config.roles_for = DUMMY_ROLES }

  describe "seed!" do
    it "writes the tours and their steps in order, as the definitions say" do
      expect(Handrails::TourCatalog.seed!(definitions)).to eq(3)

      tour = Handrails::Tour.find_by!(key: "file_issue")
      expect(tour.steps.map(&:key)).to eq(%w[welcome settings row])
      expect(tour.steps.second).to have_attributes(roles: ["admin"],
                                                   definition: { "target" => { "tour" => "settings" },
                                                                 "route" => "/app/settings" })
      expect(Handrails::Tour.order(:position).pluck(:key)).to eq(%w[file_issue billing deacons])
    end

    it "writes nothing on a second run with the same definitions" do
      Handrails::TourCatalog.seed!(definitions)
      before = [Handrails::Tour.order(:id).pluck(:id, :updated_at),
                Handrails::TourStep.order(:id).pluck(:id, :updated_at)]

      travel 1.minute do
        Handrails::TourCatalog.seed!(definitions)
      end

      expect([Handrails::Tour.order(:id).pluck(:id, :updated_at),
              Handrails::TourStep.order(:id).pluck(:id, :updated_at)]).to eq(before)
    end

    it "updates on a second run, removes seeded tours no longer listed, and leaves others alone" do
      Handrails::TourCatalog.seed!(definitions)
      Handrails::Tour.create!(key: "made_here", title: "Mine", source: "custom")

      changed = definitions.first(1)
      changed[0]["steps"] = changed[0]["steps"].first(1)
      Handrails::TourCatalog.seed!(changed)

      expect(Handrails::Tour.pluck(:key)).to contain_exactly("file_issue", "made_here")
      expect(Handrails::Tour.find_by!(key: "file_issue").steps.map(&:key)).to eq(%w[welcome])
    end

    it "refuses definitions with problems, and writes nothing" do
      broken = definitions
      broken[0]["steps"][1]["id"] = "welcome"

      expect { Handrails::TourCatalog.seed!(broken) }.to raise_error(ArgumentError, /id used twice/)
      expect(Handrails::Tour.count).to eq(0)
    end
  end

  describe "check" do
    it "finds missing wording, routes, ids and resumeFrom" do
      bad = [{ "key" => "x", "title" => "tours.nope.title",
               "steps" => [{ "id" => "a", "route" => "/app/gone", "resumeFrom" => "zzz",
                             "action" => { "type" => "type", "value" => { "term" => "tours.nope.value" } } },
                           { "title" => "handrails.errors.not_deleted" }] }]

      problems = Handrails::TourCatalog.check(bad, routes: ["/app", "/app/issues/:id"])

      expect(problems).to contain_exactly(
        'x title: no wording for "tours.nope.title"',
        'x / a: no route matches "/app/gone"',
        'x / a: resumeFrom "zzz" is not a step of this tour',
        'x / a action value: no wording for "tours.nope.value"',
        "x / step 2: no id (progress and resumeFrom need one)"
      )
      expect(Handrails::TourCatalog.check(definitions, routes: ["/app/settings"])).to eq([])
    end
  end

  describe "GET /handrails/tours" do
    before { Handrails::TourCatalog.seed!(definitions) }

    it "gives a member only the tours and steps for everyone" do
      tours = tours_for("member")

      expect(tours.pluck("key")).to eq(["file_issue"])
      expect(tours.first["steps"].pluck("id")).to eq(%w[welcome row])
      expect(tours.first["steps"].last).to eq("id" => "row", "target" => { "tour" => "row", "id" => "{{issueId}}" },
                                              "resumeFrom" => "welcome")
      expect(tours.first["modes"]).to eq(["hands_on"])
    end

    it "gives an owner the admin steps and the owner's tour" do
      tours = tours_for("owner")

      expect(tours.pluck("key")).to eq(%w[file_issue billing])
      expect(tours.first["steps"].pluck("id")).to eq(%w[welcome settings row])
      expect(tours.second["modes"]).to eq(%w[hands_on demo])
    end

    it "adds the app's own roles" do
      Handrails.config.roles_for = ->(_user, _container) { ["deacon"] }
      expect(tours_for("member").pluck("key")).to eq(%w[file_issue deacons])
    end

    it "leaves out inactive tours, and needs a signed-in person" do
      Handrails::Tour.find_by!(key: "file_issue").update!(active: false)
      expect(tours_for("member")).to eq([])

      get "/handrails/tours"
      expect(response).to have_http_status(:unauthorized)
    end
  end
end
