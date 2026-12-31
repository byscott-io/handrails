# frozen_string_literal: true

# A stand-in for a host app's own API, with tour marking switched on.
class GoalsController < ApplicationController
  include Handrails::Tracking

  def create
    goal = Goal.create!(name: params.require(:name), account_id: current_account&.id)
    render json: { id: goal.id }, status: :created
  end

  def update
    goal = Goal.find(params[:id])
    goal.update!(params.permit(:name, :status, :api_token).to_h)
    render json: { id: goal.id }
  end
end
