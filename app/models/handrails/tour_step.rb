# frozen_string_literal: true

module Handrails
  # One step of a stored tour: its id, order, who sees it, and the rest of
  # its definition (target, action, doneWhen, title, body…) as JSON, exactly
  # as TourProvider reads a step.
  class TourStep < Handrails::ApplicationRecord
    self.table_name = "tour_steps"

    belongs_to :tour, class_name: "Handrails::Tour", inverse_of: :steps

    validates :key, presence: true
    validates :position, presence: true

    # The step as TourProvider reads it. narrationUrl: where the recording of
    # its narration's current wording is, when narration is set up.
    def as_step(container: nil)
      step = (definition || {}).merge("id" => key)
      url = Handrails::TourNarration.url_for(Handrails::TourNarration.text_for(step, container: container))
      url ? step.merge("narrationUrl" => url) : step
    end
  end
end
