# frozen_string_literal: true

class Note < ApplicationRecord
  belongs_to :account
  belongs_to :person
  belongs_to :author, class_name: "User", optional: true
end
