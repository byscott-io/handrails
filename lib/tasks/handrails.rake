# frozen_string_literal: true

namespace :handrails do
  namespace :tours do
    desc "Write config/tours.yml to the tours tables"
    task seed: :environment do
      if Handrails::TourCatalog.enabled?
        puts "[handrails] #{Handrails::TourCatalog.seed!} tours from #{Handrails.config.source_path}"
      else
        puts "[handrails] no tours table; run bin/rails handrails:install:migrations db:migrate"
      end
    end

    desc "Voice each step's narration with AWS Polly and upload it to S3 (DRY_RUN=1 to count only)"
    task narrate: :environment do
      dry = ENV["DRY_RUN"].present?
      result = Handrails::TourNarration.generate!(dry_run: dry)
      line = "[handrails] narration: #{result[:made]} #{dry ? 'to voice' : 'voiced'}"
      line += ", #{result[:skipped]} already recorded" unless dry
      puts "#{line}, #{result[:characters]} characters"
    end
  end
end
