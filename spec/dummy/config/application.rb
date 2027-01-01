# frozen_string_literal: true

require "rails"
require "active_record/railtie"
require "action_controller/railtie"
require "active_job/railtie"
require "handrails"

module Dummy
  class Application < Rails::Application
    config.load_defaults Rails::VERSION::STRING.to_f
    config.root = File.expand_path("..", __dir__)
    config.eager_load = false
    config.hosts.clear
    config.secret_key_base = "test-only-secret-key-base"
    config.active_support.deprecation = :raise
    config.action_dispatch.show_exceptions = :all
    config.filter_parameters += %i[password token]
    config.logger = Logger.new(nil)
    config.active_job.queue_adapter = :test
    config.cache_store = :memory_store # rate limits
  end
end
