# frozen_string_literal: true

class Tag < ApplicationRecord
  belongs_to :account
  has_many :taggings, dependent: :destroy
  validates :name, presence: true
end
