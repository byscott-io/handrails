# frozen_string_literal: true

module Handrails
  # The other half of marking what a guided tour did (Handrails::Tours): a
  # record that was already there and is changed during a tour gets an
  # "updated" tour_records row holding its values from before, so the end
  # review can put them back (docs/TOURS.md). Needs the kind and previous
  # columns (the second tour_records_install migration).
  module TourChanges
    Tours = Handrails::Tours

    class << self
      # A record that was already there, changed during a tour: keep its values
      # from before, so the review can put them back. The first value seen for
      # each attribute wins, since that is the one from before the tour. A
      # record the same run created is covered by its created row (which is
      # touched, so a later edit by the tour is not "changed since").
      def capture(record)
        return unless Tours.active? && Tours.updates_enabled?
        return if Tours.excluded?(record)

        before = previous_values(record)
        return if before.empty?

        rows = Handrails::TourRecord.where(run_id: Tours::Current.run_id, user_id: Tours::Current.user.id,
                                           record_type: record.class.polymorphic_name, record_id: record.id)
        if (created = rows.find_by(kind: "created"))
          # Only a timestamp, so changed_since? sees the tour's own edit.
          return created.touch # rubocop:disable Rails/SkipsModelValidations
        end

        if (row = rows.find_by(kind: "updated"))
          row.update!(previous: before.merge(row.previous || {}))
        else
          Handrails::TourRecord.create!(Tours.row_attributes(record).merge(kind: "updated", previous: before))
        end
      rescue StandardError => e
        Rails.logger.warn("[Handrails::Tours] could not mark a change to " \
                          "#{record.class.name}##{record.id}: #{e.message}")
      end

      # The changed attributes' values from before this save. Timestamps are
      # not the tour's doing, and anything the app filters from its logs
      # (passwords, tokens, keys) is never copied into this table.
      def previous_values(record)
        changes = record.saved_changes.except("updated_at", "created_at", "id")
        filter = ActiveSupport::ParameterFilter.new(Rails.application.config.filter_parameters)
        changes.keys.each_with_object({}) do |attr, out|
          next if filter.filter(attr => "x")[attr] != "x"

          out[attr] = changes[attr].first
        end
      end
    end
  end
end
