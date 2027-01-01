# frozen_string_literal: true

require "active_support"
require "active_support/core_ext"
require_relative "handrails/version"
require_relative "handrails/sandbox_config"
require_relative "handrails/configuration"

# Guided tours for Rails + React. This gem is the Rails engine: it stores
# tours (from config/tours.yml), serves each person the ones their roles
# allow, marks what a running tour created or changed so they can keep,
# delete or put it back, and voices narration. The npm package
# @byscott-io/handrails plays the tours in the browser.
module Handrails
  class << self
    def config
      @config ||= Configuration.new
    end

    def configure
      yield config
    end

    # For tests: forget all configuration.
    def reset_config!
      @config = nil
    end
  end
end

require_relative "handrails/tours"
require_relative "handrails/tour_changes"
require_relative "handrails/tour_check"
require_relative "handrails/tour_catalog"
require_relative "handrails/tour_narration"
require_relative "handrails/sandbox_data"
require_relative "handrails/sandboxes"
require_relative "handrails/tracking" if defined?(ActionController)
require_relative "handrails/engine" if defined?(Rails::Engine)
