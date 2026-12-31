# frozen_string_literal: true

module Handrails
  # A record a guided tour created or changed (docs/TOURS.md), kept until the
  # person decides. Created: keep it (the row goes, the record stays) or
  # delete it (destroyed through its own callbacks). Updated (kind
  # "updated", the record was there before): keep the change, or put back
  # the values in previous (through the record's own validations).
  class TourRecord < Handrails::ApplicationRecord
    self.table_name = "tour_records"

    belongs_to :record, polymorphic: true, optional: true

    scope :for_person, ->(user, container) { where(user_id: user.id, container_id: container&.id) }

    # The record was edited after the tour last touched it, so it may be real
    # work by now: the review flags it rather than offering a silent delete
    # or put-back. A row is touched each time the tour itself changes the
    # record.
    def changed_since?
      rec = record
      return false unless rec.respond_to?(:updated_at) && rec.updated_at

      rec.updated_at > (updated_at || created_at) + 2.seconds
    end

    def updated_kind?
      has_attribute?(:kind) && kind == "updated"
    end
  end
end
