# frozen_string_literal: true

module Handrails
  # What the signed-in person's guided tours created or changed in this
  # account, and what to do with it (docs/TOURS.md). Only their own rows in the current
  # container are ever listed or acted on.
  class TourRecordsController < ApplicationController
    before_action :require_table

    # GET /tour_records            every run with records left
    # GET /tour_records?run_id=…   one run
    def index
      rows = scope.order(created_at: :desc)
      rows = rows.where(run_id: params[:run_id]) if params[:run_id].present?
      render json: { runs: group(rows) }
    end

    # POST /tour_records/resolve  { delete: [ids], revert: [ids], keep: [ids], confirmed: [ids] }
    # delete is for what the tour created, newest first so a child made
    # later goes before its parent. revert is for what it changed: the
    # record's values from before the tour are put back. keep drops the mark.
    # A record edited since the tour last touched it may be real work by now,
    # so it is undone only when its id is in confirmed too: the person saw it
    # flagged and chose to undo it anyway.
    def resolve
      deleted = []
      reverted = []
      failed = []
      rows = scope.where(id: Array(params[:delete])).order(created_at: :desc, id: :desc)
      @confirmed = Array(params[:confirmed]).map(&:to_i)
      rows.each { |row| row.updated_kind? ? refuse(row, failed) : destroy_row(row, deleted, failed) }
      scope.where(id: Array(params[:revert])).order(created_at: :desc, id: :desc).each do |row|
        row.updated_kind? ? revert_row(row, reverted, failed) : refuse(row, failed)
      end
      kept = scope.where(id: Array(params[:keep])).delete_all
      render json: { deleted: deleted, reverted: reverted, kept: kept, failed: failed }
    end

    private

    def require_table
      return if Handrails::Tours.enabled?

      render json: { runs: [], error: I18n.t("handrails.errors.not_installed") },
             status: :not_found
    end

    def scope
      @scope ||= Handrails::TourRecord.for_person(handrails_user, handrails_container)
    end

    def destroy_row(row, deleted, failed)
      record = row.record
      # nil: already gone, perhaps destroyed with a parent deleted just before.
      if record && !Handrails::Tours.can_destroy?(handrails_user, record)
        return failed << { id: row.id, error: I18n.t("handrails.errors.not_allowed") }
      end
      return failed << changed_since_error(row) if record && unconfirmed_change?(row)

      if record.nil? || record.destroy
        row.destroy
        deleted << row.id
      else
        reason = record.errors.full_messages.to_sentence.presence
        failed << { id: row.id, error: reason || I18n.t("handrails.errors.not_deleted") }
      end
    rescue ActiveRecord::ActiveRecordError => e
      failed << { id: row.id, error: e.message }
    end

    # Delete is only for what the tour created, and put back only for what
    # it changed: a delete of an existing record would destroy real work.
    def refuse(row, failed)
      failed << { id: row.id, error: I18n.t("handrails.errors.not_allowed") }
    end

    def revert_row(row, reverted, failed)
      record = row.record
      if record.nil?
        row.destroy
        return reverted << row.id
      end
      unless Handrails::Tours.can_revert?(handrails_user, record)
        return failed << { id: row.id, error: I18n.t("handrails.errors.not_allowed") }
      end
      return failed << changed_since_error(row) if unconfirmed_change?(row)

      values = (row.previous || {}).slice(*record.class.column_names)
      if record.update(values)
        row.destroy
        reverted << row.id
      else
        reason = record.errors.full_messages.to_sentence.presence
        failed << { id: row.id, error: reason || I18n.t("handrails.errors.not_reverted") }
      end
    rescue ActiveRecord::ActiveRecordError => e
      failed << { id: row.id, error: e.message }
    end

    def unconfirmed_change?(row)
      row.changed_since? && @confirmed.exclude?(row.id)
    end

    def changed_since_error(row)
      { id: row.id, error: I18n.t("handrails.errors.changed_since"), changed_since: true }
    end

    def group(rows)
      rows.group_by(&:run_id).map do |run_id, items|
        first = items.last
        {
          run_id: run_id,
          tour_key: first.tour_key,
          mode: first.mode,
          created_at: first.created_at,
          records: items.map { |row| record_json(row) }
        }
      end
    end

    def record_json(row)
      record = row.record
      {
        id: row.id,
        record_type: row.record_type,
        record_id: row.record_id,
        type_label: row.record_type.safe_constantize&.model_name&.human || row.record_type.demodulize,
        label: record ? Handrails::Tours.label_for(record) : nil,
        exists: !record.nil?,
        changed_since: record ? row.changed_since? : false,
        kind: row.updated_kind? ? "updated" : "created",
        changes: row.updated_kind? ? changes_json(row, record) : [],
        created_at: row.created_at
      }
    end

    # What the tour changed in an existing record, for the review: each
    # field's name, its value before the tour and now.
    def changes_json(row, record)
      (row.previous || {}).map do |attr, before|
        {
          field: record ? record.class.human_attribute_name(attr) : attr.humanize,
          before: short(before),
          now: record ? short(record.read_attribute(attr)) : nil
        }
      end
    end

    def short(value)
      value&.to_s&.truncate(80)
    end
  end
end
