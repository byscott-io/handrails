# frozen_string_literal: true

module Handrails
  # The engine's controllers inherit from the app's own base controller
  # (config.parent_controller), so its authentication runs first. Who is
  # signed in, and in which account, come from config.current_user and
  # config.current_container, evaluated in the controller.
  class ApplicationController < Handrails.config.parent_controller.constantize
    before_action :handrails_require_user

    private

    def handrails_user
      return @handrails_user if defined?(@handrails_user)

      @handrails_user = instance_exec(&Handrails.config.current_user)
    end

    def handrails_container
      return @handrails_container if defined?(@handrails_container)

      @handrails_container = instance_exec(&Handrails.config.current_container)
    end

    def handrails_require_user
      return if handrails_user

      render json: { error: I18n.t("handrails.errors.not_signed_in") }, status: :unauthorized
    end
  end
end
