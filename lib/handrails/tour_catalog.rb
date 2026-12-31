# frozen_string_literal: true

require "yaml"

module Handrails
  # Guided tours stored as data (docs/TOURS.md): the app's default set in
  # config/tours.yml, written to the tours tables by seed!, served by
  # GET /tours filtered to what the person's roles may see, and checked
  # against the app (check) in its test suite.
  module TourCatalog
    class << self
      def enabled?
        Handrails::Tour.table_exists?
      rescue StandardError
        false
      end

      def source_path
        Rails.root.join(Handrails.config.source_path)
      end

      # The tours in the source file: an array of hashes with string keys.
      def load_source(path = source_path)
        return [] unless File.exist?(path)

        data = YAML.safe_load_file(path, permitted_classes: [], aliases: false) || []
        raise ArgumentError, "#{path}: expected a list of tours" unless data.is_a?(Array)

        data
      end

      # Writes the source's tours to the tables, by key, in file order. Tours
      # someone made elsewhere (source other than "seed") are never touched,
      # and seeded tours no longer in the file are removed. Returns the count.
      def seed!(definitions = load_source)
        return 0 unless enabled?

        problems = check(definitions)
        raise ArgumentError, "#{Handrails.config.source_path}: #{problems.join('; ')}" if problems.any?

        Handrails::Tour.transaction do
          definitions.each_with_index { |definition, index| write(definition, index) }
          Handrails::Tour.where(source: "seed").where.not(key: definitions.pluck("key")).destroy_all
        end
        definitions.size
      end

      # What this person counts as for role-specific tours and steps:
      # whatever config.roles_for says (the app's own roles). None by default,
      # so only tours and steps with no roles are shown.
      def roles_for(user, container)
        Array(Handrails.config.roles_for&.call(user, container)).compact.map(&:to_s).uniq
      end

      # Problems with tour definitions (Handrails::TourCheck), for seed!
      # and an app's own specs.
      def check(definitions, routes: nil, terms: nil)
        Handrails::TourCheck.new(routes: routes, terms: terms).problems(definitions)
      end

      private

      # Idempotent: a tour whose definition hasn't changed is not written at
      # all, so a seed at every boot touches nothing.
      def write(definition, index)
        tour = Handrails::Tour.find_or_initialize_by(key: definition["key"])
        return if tour.persisted? && tour.source != "seed"

        tour.assign_attributes(
          title: definition["title"], description: definition["description"],
          modes: definition["modes"], roles: definition["roles"].presence,
          position: index, active: definition.fetch("active", true), source: "seed"
        )
        tour.save! if tour.changed?
        write_steps(tour, Array(definition["steps"]))
      end

      def write_steps(tour, steps)
        wanted = steps.each_with_index.map do |step, position|
          { key: step["id"], position: position, roles: step["roles"].presence, definition: step.except("id", "roles") }
        end
        current = tour.steps.reload.map do |s|
          { key: s.key, position: s.position, roles: s.roles, definition: s.definition }
        end
        return if current == wanted

        tour.steps.delete_all
        wanted.each { |attrs| tour.steps.create!(attrs) }
      end
    end
  end
end
