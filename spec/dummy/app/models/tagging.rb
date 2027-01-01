# frozen_string_literal: true

class Tagging < ApplicationRecord
  belongs_to :person
  belongs_to :tag
end
