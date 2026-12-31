# frozen_string_literal: true

class Goal < ApplicationRecord
  belongs_to :account, optional: true
  validates :name, presence: true
end
