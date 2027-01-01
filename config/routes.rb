# frozen_string_literal: true

Handrails::Engine.routes.draw do
  get "tours", to: "tours#index"
  get "tour_records", to: "tour_records#index"
  post "tour_records/resolve", to: "tour_records#resolve"
  post "sandboxes", to: "sandboxes#create"
  get "sandboxes/open", to: "sandboxes#open", as: :open_sandboxes
  get "sandbox", to: "sandboxes#show"
  patch "sandbox", to: "sandboxes#update"
  post "sandbox/email_link", to: "sandboxes#email_link"
end
