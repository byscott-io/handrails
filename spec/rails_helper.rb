# frozen_string_literal: true

ENV["RAILS_ENV"] = "test"
require "spec_helper"
require_relative "dummy/config/environment"
require "rspec/rails"

# An in-memory database: the host app's own tables, then the engine's
# migrations, so the specs run exactly the schema an app gets from
# handrails:install:migrations.
ActiveRecord::Migration.verbose = false
ActiveRecord::Schema.define do
  create_table(:users) { |t| t.string :name }
  create_table(:accounts) { |t| t.string :name }
  create_table(:memberships) do |t|
    t.references :user
    t.references :account
    t.string :role, null: false, default: "member"
  end
  # For the sandbox data loader.
  create_table(:tags) do |t|
    t.references :account
    t.string :name
  end
  create_table(:people) do |t|
    t.references :account
    t.string :name
    t.date :joined_on
    t.timestamps
  end
  create_table(:taggings) do |t|
    t.references :person
    t.references :tag
  end
  create_table(:notes) do |t|
    t.references :account
    t.references :person
    t.references :author
    t.string :body
    t.timestamps
  end
  create_table(:goals) do |t|
    t.references :account
    t.string :name
    t.string :status
    t.string :api_token
    t.timestamps
  end
end
ActiveRecord::MigrationContext.new(Handrails::Engine.root.join("db/migrate").to_s).migrate

module HandrailsSpecHelpers
  def auth_json_headers(user, account)
    { "X-User-Id" => user.id.to_s, "X-Account-Id" => account.id.to_s,
      "Content-Type" => "application/json", "Accept" => "application/json" }
  end
end

RSpec.configure do |config|
  config.use_transactional_fixtures = true
  config.include ActiveSupport::Testing::TimeHelpers
  config.include HandrailsSpecHelpers
  config.infer_spec_type_from_file_location!
end
