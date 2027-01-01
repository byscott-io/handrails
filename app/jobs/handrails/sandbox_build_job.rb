# frozen_string_literal: true

module Handrails
  # Builds one sandbox for the warm pool (Handrails::Sandboxes.refill!), or,
  # given an id, loads the data into one a visitor already holds.
  class SandboxBuildJob < ApplicationJob
    queue_as :default

    def perform(sandbox_id = nil)
      return unless Handrails::Sandboxes.enabled?

      if sandbox_id
        sandbox = Handrails::Sandbox.find_by(id: sandbox_id, status: "building")
        sandbox&.load_data!
      else
        Handrails::Sandbox.build!
      end
    end
  end
end
