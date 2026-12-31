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
