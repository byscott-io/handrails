# frozen_string_literal: true

module Handrails
  # Problems with tour definitions stored as data (config/tours.yml), so a
  # tour that drifted from the app fails its test suite, not a person
  # mid-tour. The same rules as the JS checkTours:
  #
  #   problems = Handrails::TourCatalog.check(Handrails::TourCatalog.load_source,
  #                                             routes: app_routes)
  #   expect(problems).to eq([])
  #
  # terms: (key) -> bool, I18n by default. routes: the app's route patterns
  # ("/app/issues/:id"); without them, routes aren't checked. What it cannot
  # see is whether a step's element is on screen: a browser run shows that.
  class TourCheck
    TERM_KEY = /\A[\w-]+(\.[\w-]+)+\z/

    def initialize(routes: nil, terms: nil)
      @routes = routes
      @terms = terms || ->(key) { I18n.exists?(key, :en) }
    end

    def problems(definitions)
      @problems = []
      keys = []
      Array(definitions).each do |tour|
        unless tour.is_a?(Hash) && tour["key"].present?
          @problems << "a tour has no key"
          next
        end
        @problems << "two tours share the key \"#{tour['key']}\"" if keys.include?(tour["key"])
        keys << tour["key"]
        check_tour(tour)
      end
      @problems
    end

    private

    def check_tour(tour)
      name = tour["key"]
      @problems << "#{name}: no title" if tour["title"].blank?
      wording(tour["title"], "#{name} title")
      wording(tour["description"], "#{name} description")

      steps = Array(tour["steps"])
      @problems << "#{name}: no steps" if steps.empty?
      ids = steps.map { |s| s.is_a?(Hash) ? s["id"] : nil }
      steps.each_with_index do |step, i|
        check_step(step, "#{name} / #{step['id'] || "step #{i + 1}"}", ids)
      end
    end

    def check_step(step, at, ids)
      @problems << "#{at}: no id (progress and resumeFrom need one)" if step["id"].blank?
      @problems << "#{at}: id used twice" if step["id"].present? && ids.count(step["id"]) > 1
      wording(step["title"], "#{at} title")
      wording(step["body"], "#{at} body")
      wording(step["narration"], "#{at} narration")
      wording(step.dig("demo", "nextLabel"), "#{at} demo.nextLabel")
      value = step.dig("action", "value")
      wording(value["term"], "#{at} action value") if value.is_a?(Hash)
      if step["resumeFrom"] && ids.exclude?(step["resumeFrom"])
        @problems << "#{at}: resumeFrom \"#{step['resumeFrom']}\" is not a step of this tour"
      end
      return unless @routes && step["route"].is_a?(String) && @routes.none? { |r| route_matches?(r, step["route"]) }

      @problems << "#{at}: no route matches \"#{step['route']}\""
    end

    # A term key with no wording is a problem; plain text is not checked.
    def wording(value, label)
      return unless value.is_a?(String) && value.match?(TERM_KEY) && !@terms.call(value)

      @problems << "#{label}: no wording for \"#{value}\""
    end

    # :params match any segment; a trailing * matches the rest; a bare
    # catch-all is the router's fallback, not a destination.
    def route_matches?(pattern, path)
      return false if ["*", "/*"].include?(pattern)

      a = pattern.split("?").first.sub(%r{/+\z}, "").split("/", -1)
      b = path.split("?").first.sub(%r{/+\z}, "").split("/", -1)
      segment = ->(seg, i) { seg.start_with?(":") || seg == b[i] }
      return a[0...-1].each_with_index.all?(&segment) if pattern.end_with?("*")

      a.length == b.length && a.each_with_index.all?(&segment)
    end
  end
end
