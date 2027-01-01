# frozen_string_literal: true

module Handrails
  # Settings for sandboxes (docs/SANDBOXES.md): throwaway accounts that a
  # visitor with no account is signed into, to watch a marketing tour and try
  # the app. Set under config.sandbox:
  #
  #   Handrails.configure do |config|
  #     config.sandbox.create_account = lambda do |sandbox|
  #       account = Account.create!(name: "Demo", sandbox: true)
  #       user = account.users.create!(name: "You", email: "demo-#{sandbox.id}@example.invalid")
  #       { user: user, container: account }
  #     end
  #     config.sandbox.sign_in = ->(user, _sandbox) { sign_in(user) }
  #   end
  #
  # Sandboxes are off until create_account and sign_in are both set.
  class SandboxConfig
    # (sandbox) -> { user:, container: }: makes the empty account and the user
    # a visitor is signed in as. Runs in a job for the warm pool, and in the
    # request when the pool is empty.
    attr_accessor :create_account
    # Evaluated in a controller, (user, sandbox): signs the visitor in, with a
    # session that lasts as long as the sandbox.
    attr_accessor :sign_in
    # (user, container): deletes what create_account made, after every record
    # the sandbox created is gone. Default: destroy both.
    attr_accessor :destroy_account
    # (container) -> bool: is this account a sandbox? Called on every request
    # that includes Handrails::Tracking, so an app with a sandbox column
    # answers from it without a query. Default: looks it up.
    attr_accessor :sandbox_container
    # The demo data, relative to the app's root (Handrails::SandboxData).
    attr_accessor :data_path
    # The attribute the data loader sets to the sandbox's account on every
    # record that has it, unless the row sets it.
    attr_accessor :container_attribute
    # The warm pool: at least min ready sandboxes, more as claims pick up,
    # never more than max (ready and building together).
    attr_accessor :pool_min, :pool_max
    # A sandbox lives until midnight (the visitor's time) on the day they
    # choose, today unless they pick another; never less than idle_grace
    # after they last used it, and never more than max_days after they
    # first opened it.
    attr_accessor :idle_grace, :max_days
    # Last use is written at most this often, not on every request.
    attr_accessor :touch_every
    # Passed to Rails' rate_limit (7.2+) for claiming a sandbox and emailing
    # its link, per visitor address. nil for none.
    attr_accessor :rate_limit
    # (name, properties): the demo.* events (launched, returned, link_emailed,
    # expired), for the app's analytics. properties carry sandbox_id, demo
    # and visitor_id, never the sandbox's user or account id.
    attr_accessor :on_event
    # Evaluated in a controller, (sandbox, email, url): sends the visitor a
    # link back to their sandbox. nil: the banner offers no email button.
    attr_accessor :on_email_link
    # Where the emailed link lands once it has signed the visitor in.
    attr_accessor :after_open_path

    def initialize
      @create_account = nil
      @sign_in = nil
      @destroy_account = lambda do |user, container|
        container&.destroy
        user&.destroy
      end
      @sandbox_container = ->(container) { Handrails::Sandbox.exists?(container_id: container.id) }
      @data_path = "db/sandbox.yml"
      @container_attribute = :account
      @pool_min = 3
      @pool_max = 20
      @idle_grace = 1.hour
      @max_days = 7
      @touch_every = 5.minutes
      @rate_limit = { to: 10, within: 1.hour }
      @on_event = nil
      @on_email_link = nil
      @after_open_path = "/"
    end

    def enabled?
      create_account.present? && sign_in.present?
    end
  end
end
