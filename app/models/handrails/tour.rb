# frozen_string_literal: true

module Handrails
  # A guided tour stored as data (docs/TOURS.md). The default set comes from
  # the app's config/tours.yml through Handrails::TourCatalog.seed!.
  class Tour < Handrails::ApplicationRecord
    self.table_name = "tours"

    has_many :steps, -> { order(:position) }, class_name: "Handrails::TourStep",
                                              inverse_of: :tour, dependent: :delete_all

    validates :key, presence: true, uniqueness: true
    validates :title, presence: true

    scope :active, -> { where(active: true).order(:position, :id) }

    # roles empty or null: everyone; otherwise anyone holding one of them.
    def self.visible_to?(roles, wanted)
      wanted.blank? || Array(wanted).map(&:to_s).intersect?(roles)
    end

    # The tour as TourProvider takes it, with only the steps these roles see;
    # a step with a recording of its narration carries narrationUrl.
    def as_tour(roles, container: nil)
      {
        key: key,
        title: title,
        description: description,
        modes: modes.presence || %w[hands_on demo],
        steps: steps.select { |s| self.class.visible_to?(roles, s.roles) }.map { |s| s.as_step(container: container) }
      }.compact
    end
  end
end
