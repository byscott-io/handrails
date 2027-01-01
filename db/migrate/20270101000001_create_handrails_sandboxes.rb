# frozen_string_literal: true

class CreateHandrailsSandboxes < ActiveRecord::Migration[7.1]
  def change
    # A throwaway demo account (docs/SANDBOXES.md): built ahead into the warm
    # pool, claimed by one visitor, deleted when it expires.
    create_table :handrails_sandboxes do |t|
      t.string :status, null: false, default: "building" # building ready claimed expired failed
      t.string :fingerprint, null: false # data file + schema it was built from
      t.string :container_type
      t.bigint :container_id
      t.string :user_type
      t.bigint :user_id
      t.string :demo # the marketing tour it was opened for
      t.string :visitor_id # the app's analytics visitor, if it sent one
      t.string :time_zone # the visitor's, for "midnight tonight"
      t.date :keep_until # the day the visitor chose, if any
      t.datetime :build_started_at
      t.datetime :ready_at
      t.float :build_seconds
      t.datetime :claimed_at
      t.datetime :last_seen_at
      t.datetime :expires_at
      t.text :error
      t.timestamps
    end
    add_index :handrails_sandboxes, %i[status fingerprint]
    add_index :handrails_sandboxes, :container_id, unique: true
    add_index :handrails_sandboxes, :expires_at

    # Every record created in a sandbox, by its data or by the visitor, so it
    # can be deleted exactly, newest first, when the sandbox expires.
    create_table :handrails_sandbox_records do |t|
      t.bigint :sandbox_id, null: false
      t.string :record_type, null: false
      t.bigint :record_id, null: false
      t.datetime :created_at, null: false
    end
    add_index :handrails_sandbox_records, %i[sandbox_id id]
  end
end
