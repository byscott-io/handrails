# frozen_string_literal: true

module Handrails
  # A record created in a sandbox, deleted with it (Handrails::Sandbox#clean_up!).
  class SandboxRecord < Handrails::ApplicationRecord
    self.table_name = "handrails_sandbox_records"

    belongs_to :sandbox, class_name: "Handrails::Sandbox"
  end
end
