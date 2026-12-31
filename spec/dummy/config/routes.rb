# frozen_string_literal: true

Rails.application.routes.draw do
  mount Handrails::Engine => "/handrails"
  post "/api/goals", to: "goals#create"
  patch "/api/goals/:id", to: "goals#update"
end
