# frozen_string_literal: true

require_relative "lib/handrails/version"

Gem::Specification.new do |spec|
  spec.name = "handrails"
  spec.version = Handrails::VERSION
  spec.authors = ["Scott Gibson"]
  spec.email = ["scott@byscott.io"]

  spec.summary = "Guided tours for Rails + React: demos and hands-on walkthroughs"
  spec.description = "A Rails engine that stores guided tours, serves each person the ones their roles " \
                     "allow, marks what a tour created so they can keep or undo it, and voices narration. " \
                     "The @byscott-io/handrails npm package plays the tours in the browser."
  spec.homepage = "https://github.com/byscott-io/handrails"
  spec.license = "MIT"
  spec.required_ruby_version = ">= 3.1"

  spec.metadata["source_code_uri"] = spec.homepage
  # Publish to public RubyGems.org only, so a stray push can't go elsewhere.
  spec.metadata["allowed_push_host"] = "https://rubygems.org"
  spec.metadata["rubygems_mfa_required"] = "true"

  spec.files = Dir["app/**/*", "config/**/*", "db/**/*", "lib/**/*.{rb,rake}", "VERSION", "LICENSE", "README.md",
                   "CHANGELOG.md"]
  spec.require_paths = ["lib"]

  spec.add_dependency "rails", ">= 7.1"
end
