# frozen_string_literal: true

class Person < ApplicationRecord
  belongs_to :account
  has_many :taggings, dependent: :destroy
  has_many :tags, through: :taggings
  has_many :notes, dependent: :destroy
  validates :name, presence: true
end
