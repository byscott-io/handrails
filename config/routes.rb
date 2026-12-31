# frozen_string_literal: true

Handrails::Engine.routes.draw do
  get "tours", to: "tours#index"
  get "tour_records", to: "tour_records#index"
  post "tour_records/resolve", to: "tour_records#resolve"
end
