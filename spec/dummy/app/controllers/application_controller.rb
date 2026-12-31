# frozen_string_literal: true

# A stand-in for a host app's API authentication: the user and account come
# from headers here; a real app uses its session or tokens.
class ApplicationController < ActionController::API
  private

  def current_user
    return @current_user if defined?(@current_user)

    @current_user = User.find_by(id: request.headers["X-User-Id"])
  end

  def current_account
    return nil unless current_user

    if defined?(@current_account)
      @current_account
    else
      @current_account = current_user.accounts.find_by(id: request.headers["X-Account-Id"])
    end
  end
end
