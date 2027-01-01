# frozen_string_literal: true

module Handrails
  # Schedule every few minutes: deletes expired sandboxes and keeps the warm
  # pool full (Handrails::Sandboxes.sweep!).
  class SandboxSweepJob < ApplicationJob
    queue_as :default

    def perform
      Handrails::Sandboxes.sweep! if Handrails::Sandboxes.enabled?
    end
  end
end
