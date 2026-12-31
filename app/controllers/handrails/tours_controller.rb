# frozen_string_literal: true

module Handrails
  # The guided tours this person may see, as TourProvider takes them
  # (docs/TOURS.md): active tours whose roles they hold, each with only the
  # steps their roles allow. Without the tables, an empty list: an app that
  # defines tours in code only has nothing to add.
  class ToursController < ApplicationController
    # GET /tours
    def index
      return render(json: { tours: [] }) unless Handrails::TourCatalog.enabled?

      container = handrails_container
      roles = Handrails::TourCatalog.roles_for(handrails_user, container)
      tours = Handrails::Tour.active.includes(:steps)
                             .select { |tour| Handrails::Tour.visible_to?(roles, tour.roles) }
      render json: { tours: tours.map { |tour| tour.as_tour(roles, container: container) } }
    end
  end
end
