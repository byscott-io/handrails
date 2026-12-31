# frozen_string_literal: true

class CreateHandrailsTours < ActiveRecord::Migration[7.1]
  def change
    # Guided tours as data. The app's default set lives in config/tours.yml and
    # is written here by Handrails::TourCatalog.seed! (rake handrails:tours:seed).
    create_table :tours do |t|
      t.string :key, null: false
      t.string :title, null: false
      t.string :description
      t.json :modes                  # ["hands_on", "demo"]; null means both
      t.json :roles                  # who sees it; null or [] means everyone
      t.integer :position, null: false, default: 0
      t.boolean :active, null: false, default: true
      t.string :source, null: false, default: "seed" # seed: from config/tours.yml
      t.timestamps
    end
    add_index :tours, :key, unique: true

    create_table :tour_steps do |t|
      t.references :tour, null: false, foreign_key: true
      t.string :key, null: false     # the step's id
      t.integer :position, null: false
      t.json :roles                  # who sees this step; null or [] means everyone
      t.json :definition, null: false # target, action, doneWhen, title, body…
      t.timestamps
    end
    add_index :tour_steps, %i[tour_id key], unique: true
  end
end
