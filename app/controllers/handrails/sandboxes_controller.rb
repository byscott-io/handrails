# frozen_string_literal: true

module Handrails
  # Sandboxes for marketing tours (docs/SANDBOXES.md).
  #
  #   POST  /sandboxes             claim one and sign the visitor in
  #   GET   /sandboxes/open        the emailed link back in
  #   GET   /sandbox               the signed-in visitor's sandbox (the banner)
  #   PATCH /sandbox               { keep_until: "2027-01-07" }
  #   POST  /sandbox/email_link    { email }
  #
  # Claiming is a POST, so a crawler following a launch link never takes one.
  class SandboxesController < ApplicationController
    skip_before_action :handrails_require_user, only: %i[create open]
    before_action :require_enabled
    before_action :require_sandbox, only: %i[show update email_link]

    if respond_to?(:rate_limit) && (limit = Handrails.config.sandbox.rate_limit)
      rate_limit(**limit, only: %i[create email_link])
    end

    def show
      @sandbox.touch_access!
      render json: { sandbox: @sandbox.summary }
    end

    def create
      fingerprint = Handrails::SandboxData.new.fingerprint
      visitor = { demo: params[:demo].to_s[Handrails::Tours::TOUR_KEY],
                  visitor_id: params[:visitor_id].to_s.first(100), time_zone: params[:time_zone].to_s }
      sandbox = Handrails::Sandbox.claim(fingerprint: fingerprint, **visitor)
      unless sandbox
        sandbox = Handrails::Sandbox.start_for_visitor!(fingerprint: fingerprint, **visitor)
        Handrails::SandboxBuildJob.perform_later(sandbox.id)
      end
      instance_exec(sandbox.user, sandbox, &Handrails.config.sandbox.sign_in)
      Handrails::Sandboxes.event("demo.launched", sandbox, from_pool: sandbox.ready?)
      Handrails::Sandboxes.refill!(fingerprint: fingerprint)
      render json: { sandbox: sandbox.summary }, status: :created
    end

    def open
      sandbox = Handrails::Sandbox.from_link_token(params[:token])
      return render(json: { error: I18n.t("handrails.errors.sandbox_gone") }, status: :not_found) unless sandbox&.user

      instance_exec(sandbox.user, sandbox, &Handrails.config.sandbox.sign_in)
      sandbox.touch_access!
      Handrails::Sandboxes.event("demo.returned", sandbox)
      redirect_to Handrails.config.sandbox.after_open_path, allow_other_host: false
    end

    def update
      @sandbox.keep_until!(params.require(:keep_until))
      render json: { sandbox: @sandbox.summary }
    rescue ArgumentError # Date::Error too
      render json: { error: I18n.t("handrails.errors.sandbox_date", date: @sandbox.max_keep_date.iso8601) },
             status: :unprocessable_content
    end

    def email_link
      hook = Handrails.config.sandbox.on_email_link
      email = params[:email].to_s.strip
      unless hook && email.match?(URI::MailTo::EMAIL_REGEXP)
        return render json: { error: I18n.t("handrails.errors.sandbox_email") }, status: :unprocessable_content
      end

      url = handrails.open_sandboxes_url(token: @sandbox.link_token)
      instance_exec(@sandbox, email, url, &hook)
      Handrails::Sandboxes.event("demo.link_emailed", @sandbox)
      render json: { sent: true }
    end

    private

    def require_enabled
      return if Handrails::Sandboxes.enabled?

      render json: { error: I18n.t("handrails.errors.sandboxes_off") }, status: :not_found
    end

    def require_sandbox
      @sandbox = Handrails::Sandbox.find_for(handrails_container)
      return if @sandbox&.claimed?

      render json: { error: I18n.t("handrails.errors.not_a_sandbox") }, status: :not_found
    end
  end
end
