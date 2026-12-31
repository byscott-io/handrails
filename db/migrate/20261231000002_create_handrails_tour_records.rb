# frozen_string_literal: true

class CreateHandrailsTourRecords < ActiveRecord::Migration[7.1]
  def change
    # One row per record a guided tour created or changed, until the person
    # keeps, deletes or puts it back. kind is created or updated; previous
    # holds an updated record's values from before the tour.
    create_table :tour_records do |t|
      t.bigint :user_id, null: false
      t.bigint :container_id
      t.string :record_type, null: false
      t.bigint :record_id, null: false
      t.string :run_id, null: false
      t.string :tour_key, null: false
      t.string :mode, null: false
      t.string :kind, null: false, default: "created"
      t.json :previous
      t.timestamps
    end
    add_index :tour_records, %i[user_id container_id run_id]
    add_index :tour_records, %i[record_type record_id]
  end
end
