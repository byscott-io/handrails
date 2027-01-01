# frozen_string_literal: true

module Handrails
  class Engine < ::Rails::Engine
    isolate_namespace Handrails

    # Mark what a running tour creates or changes (Handrails::Tours). A no-op
    # on every request that carries no tour header.
    initializer "handrails.capture" do
      ActiveSupport.on_load(:active_record) do
        include Handrails::Tours::Capture
        # Mark what is created in a sandbox (Handrails::Sandboxes). A no-op
        # outside one.
        include Handrails::Sandboxes::Capture
      end
    end
  end
end
