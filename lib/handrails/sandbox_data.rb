# frozen_string_literal: true

require "yaml"
require "digest"

module Handrails
  # Demo data for a sandbox, from a YAML file (docs/SANDBOXES.md):
  #
  #   Tag:
  #     - ref: youth
  #       name: Youth
  #   Person:
  #     - ref: jane
  #       name: Jane Carter
  #       tags: [youth]        # a has_many, by ref
  #       joined_on: -90d      # relative to when the sandbox is built
  #   Note:
  #     - person: jane         # a belongs_to, by ref
  #       author: $user        # the visitor's user; $account is the account
  #       body: Visited after surgery.
  #       created_at: -3d
  #       photo: { file: db/sandbox/photo.jpg }   # an Active Storage attachment
  #
  # Top-level keys are model class names, loaded in file order (a key
  # starting with _ is skipped, to hold shared YAML anchors); a row may
  # link only to refs defined above it. A record gets the sandbox's account
  # through config.sandbox.container_attribute unless the row sets it.
  # Records are created through the models, so validations and callbacks run.
  class SandboxData
    class Error < StandardError; end

    RELATIVE = /\A(now|today|[+-]\d+(?:\.\d+)?[mhdwy])(?:@(\d{1,2}):(\d{2}))?\z/
    UNITS = { "m" => :minutes, "h" => :hours, "d" => :days, "w" => :weeks, "y" => :years }.freeze

    attr_reader :path

    def initialize(path = nil)
      @path = Pathname(path || Rails.root.join(Handrails.config.sandbox.data_path))
    end

    def exists?
      path.file?
    end

    # Changes when the data file or the database schema does, so a warm
    # sandbox built from an older one is discarded rather than handed out.
    def fingerprint
      content = exists? ? path.read : ""
      version = ActiveRecord::Base.connection_pool.migration_context.current_version
      Digest::SHA256.hexdigest("#{content}\n#{version}")[0, 32]
    end

    def document
      @document ||= begin
        doc = exists? ? YAML.safe_load(path.read, aliases: true, permitted_classes: [Date, Time, Symbol]) : {}
        raise Error, "#{path}: the top level must be a map of model names" unless doc.nil? || doc.is_a?(Hash)

        doc || {}
      end
    end

    # Creates every row. Returns the records by ref.
    def load!(container:, user:, now: Time.current)
      @now = now
      @refs = { "$user" => user, "$account" => container }
      @container = container
      document.each do |model_name, rows|
        next if model_name.to_s.start_with?("_") # shared anchors, not a model

        klass = model_name.to_s.safe_constantize
        raise Error, "#{model_name}: no such model" unless klass.is_a?(Class) && klass < ActiveRecord::Base
        raise Error, "#{model_name}: expected a list of rows" unless rows.is_a?(Array)

        rows.each_with_index { |row, i| create_row(klass, row, "#{model_name} ##{i + 1}") }
      end
      @refs.except("$user", "$account")
    end

    private

    def create_row(klass, row, where)
      raise Error, "#{where}: expected a map of attributes" unless row.is_a?(Hash)

      row = row.stringify_keys
      ref = row.delete("ref")
      raise Error, "#{where}: ref #{ref} is already used" if ref && @refs.key?(ref.to_s)

      record = klass.new
      assign_container(record, row)
      attachments = {}
      row.each do |key, value|
        if klass.respond_to?(:reflect_on_attachment) && klass.reflect_on_attachment(key)
          attachments[key] = value
        else
          assign(record, key, value, where)
        end
      end
      attachments.each { |key, value| attach(record, key, value, where) }
      save(record, where)
      @refs[ref.to_s] = record if ref
    end

    def assign_container(record, row)
      attr = Handrails.config.sandbox.container_attribute.to_s
      return if attr.blank? || row.key?(attr) || row.key?("#{attr}_id")

      record.public_send("#{attr}=", @container) if record.respond_to?("#{attr}=")
    end

    def assign(record, key, value, where)
      reflection = record.class.reflect_on_association(key.to_sym)
      value = if reflection&.collection?
                Array(value).map { |v| lookup(v, where, key) }
              elsif reflection
                value.nil? ? nil : lookup(value, where, key)
              else
                cast(record, key, value)
              end
      raise Error, "#{where}: unknown attribute #{key}" unless record.respond_to?("#{key}=")

      record.public_send("#{key}=", value)
    end

    def lookup(value, where, key)
      @refs.fetch(value.to_s) { raise Error, "#{where}: #{key} names ref #{value}, which is not defined above it" }
    end

    # "-3d" -> three days before the build, "+2w@09:30" -> two weeks later at
    # 9:30; a date column gets the date.
    def cast(record, key, value)
      return value unless value.is_a?(String) && (m = value.match(RELATIVE))

      time = case m[1]
             when "now" then @now
             when "today" then @now.beginning_of_day
             else relative(m[1])
             end
      time = time.change(hour: m[2].to_i, min: m[3].to_i) if m[2]
      column = record.class.columns_hash[key.to_s]
      column&.type == :date ? time.to_date : time
    end

    def relative(text)
      amount = text[0..-2].to_f
      unit = UNITS.fetch(text[-1])
      amount = amount.to_i if amount == amount.to_i
      @now + amount.public_send(unit)
    end

    def attach(record, key, value, where)
      files = value.is_a?(Array) ? value : [value]
      files.each do |spec|
        file = spec.is_a?(Hash) ? spec.stringify_keys["file"] : spec
        full = Rails.root.join(file.to_s)
        raise Error, "#{where}: #{key} file #{file} not found" unless full.file?

        record.public_send(key).attach(io: full.open, filename: full.basename.to_s)
      end
    end

    def save(record, where)
      record.save!
    rescue ActiveRecord::RecordInvalid => e
      raise Error, "#{where}: #{e.record.errors.full_messages.to_sentence}"
    end
  end
end
