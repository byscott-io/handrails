# frozen_string_literal: true

module Handrails
  # Include in the app's API base controller, after its authentication, so
  # records a running tour creates are marked:
  #
  #   class Api::BaseController < ApplicationController
  #     before_action :authenticate_user!
  #     include Handrails::Tracking
  #   end
  #
  # Who and which account come from config.current_user and
  # config.current_container, never from the header. In a sandbox account it
  # also marks what the request creates, for deletion with the sandbox, and
  # counts the visit (Handrails::Sandboxes).
  module Tracking
    extend ActiveSupport::Concern

    included do
      before_action :handrails_begin_tour_request
    end

    private

    def handrails_begin_tour_request
      user = instance_exec(&Handrails.config.current_user)
      container = instance_exec(&Handrails.config.current_container)
      Handrails::Tours.begin_request(request, user: user, container: container)
      Handrails::Sandboxes.begin_request(container)
    end
  end
end
