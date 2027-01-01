# frozen_string_literal: true

module Handrails
  # Settings, in config/initializers/handrails.rb:
  #
  #   Handrails.configure do |config|
  #     config.current_user = -> { current_user }
  #     config.current_container = -> { current_account }
  #     config.roles_for = ->(user, account) { [user.role] }
  #     config.capture_exclude += ["AuditEvent", /\ALog/]
  #   end
  #
  # Every setting has a default that works on its own.
  class Configuration
    # The app controller the engine's controllers inherit from, so its
    # authentication runs first.
    attr_accessor :parent_controller
    # Evaluated in a controller: the signed-in user, or nil.
    attr_accessor :current_user
    # Evaluated in a controller: the account (tenant) the user is working in,
    # or nil for an app with none.
    attr_accessor :current_container
    # The request header the browser package sends while a tour runs. Must
    # match the npm package's host header.
    attr_accessor :header
    # The tours file, relative to the app's root.
    attr_accessor :source_path
    # (user, container) -> role names, for role-specific tours and steps.
    attr_accessor :roles_for
    # Model class names (String or Regexp) never marked as a tour's doing.
    # Framework models and the engine's own are excluded already
    # (Handrails::Tours::ALWAYS_EXCLUDED).
    attr_accessor :capture_exclude
    # (user, record) -> bool: may this person delete this record from the
    # review? Default: yes, since they created it in their own tour.
    attr_accessor :can_destroy
    # (user, record) -> bool: may this person put back what a tour changed in
    # this (already existing) record? Default: yes.
    attr_accessor :can_revert
    # (record) -> String or nil: how a record is named in the review.
    attr_accessor :label
    # Spoken narration for demos: { bucket:, region:, prefix:, voice:, engine: }
    # (Handrails::TourNarration); nil for none.
    attr_accessor :narration
    # (key, container) -> the narration script for a wording key. I18n by
    # default; an app with per-account wording passes its own.
    attr_accessor :narration_text
    # Throwaway demo accounts for marketing tours (Handrails::SandboxConfig).
    attr_reader :sandbox

    def initialize
      @parent_controller = "ActionController::Base"
      @current_user = -> { respond_to?(:current_user, true) ? current_user : nil }
      @current_container = -> {}
      @header = "X-Handrails-Tour"
      @source_path = "config/tours.yml"
      @roles_for = nil
      @capture_exclude = []
      @can_destroy = nil
      @can_revert = nil
      @label = nil
      @narration = nil
      @narration_text = ->(key, _container) { I18n.t(key, default: key) }
      @sandbox = SandboxConfig.new
    end
  end
end
