# frozen_string_literal: true

# A membership role, plus "admin" for owners: how a host app might map its
# own roles onto tour roles.
DUMMY_ROLES = lambda do |user, account|
  roles = Membership.where(user_id: user.id, account_id: account&.id).pluck(:role)
  roles + (roles.include?("owner") ? ["admin"] : [])
end

Handrails.configure do |config|
  config.parent_controller = "ApplicationController"
  config.current_user = -> { current_user }
  config.current_container = -> { current_account }
  config.roles_for = DUMMY_ROLES
end

# Sandboxes: a new account with its owner; signing in is a response header
# here, a session or token in a real app.
Handrails.configure do |config|
  config.sandbox.create_account = lambda do |sandbox|
    account = Account.create!(name: "Demo #{sandbox.id}")
    user = User.create!(name: "Visitor")
    Membership.create!(user: user, account: account, role: "owner")
    { user: user, container: account }
  end
  config.sandbox.sign_in = ->(user, _sandbox) { response.headers["X-Signed-In-As"] = user.id.to_s }
end
