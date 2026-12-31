# frozen_string_literal: true

require "digest"

module Handrails
  # Spoken narration for demos (docs/TOURS.md, "Narration"). A step's
  # narration is a term key with a fuller script than its card. The rake task
  # handrails:tours:narrate voices each one with AWS Polly and uploads the
  # MP3 to S3, at a path made from the voice and a digest of the words. So:
  #
  # - a changed script is a new file, and an unchanged one is never redone;
  # - the server finds a step's audio from its current wording alone, with
  #   no table and no call to AWS on the request path;
  # - wording with no recording (new, or an account's own override) has no
  #   file, and the demo falls back to its countdown.
  #
  # The bucket stays private: GET /tours hands the browser a short-lived
  # signed link to each recording (signed locally, no request to AWS).
  #
  #   config.narration = {
  #     bucket: "my-tour-narration", region: "us-east-1",
  #     prefix: "myapp",                       # default: the app's name
  #     voice: "Joanna", engine: "neural",     # Polly's voice and engine
  #   }
  #
  # Needs aws-sdk-s3 (and aws-sdk-polly to generate) in the app's Gemfile,
  # and AWS credentials from the default chain (an instance role, say),
  # allowed polly:SynthesizeSpeech and s3:GetObject, PutObject and ListBucket.
  module TourNarration
    DEFAULTS = { voice: "Joanna", engine: "neural", region: "us-east-1" }.freeze
    MAX_CHARS = 3000 # Polly's limit for one request
    LINK_TTL = 3 * 3600 # long enough for any tour

    class << self
      def settings
        raw = Handrails.config.narration
        return nil if raw.blank? || raw[:bucket].blank?

        DEFAULTS.merge(prefix: default_prefix).merge(raw.to_h.symbolize_keys)
      end

      def enabled? = !settings.nil?

      # Where the recording of these words lives, relative to the bucket.
      def key_for(text, opts = settings)
        "#{opts[:prefix]}/#{opts[:voice]}-#{opts[:engine]}/#{Digest::SHA256.hexdigest(text.to_s)}.mp3"
      end

      # A signed link to the recording of these words, or nil without
      # narration settings, words, the SDK or credentials. Whether a recording
      # exists is not checked: a missing one fails in the browser, which then
      # falls back to the countdown.
      def url_for(text, opts = settings)
        return nil if opts.nil? || text.blank?

        presigner(opts).presigned_url(:get_object, bucket: opts[:bucket], key: key_for(text, opts),
                                                   expires_in: LINK_TTL)
      rescue LoadError, StandardError => e
        Rails.logger.warn("[TourNarration] no link: #{e.class}: #{e.message}")
        nil
      end

      # Tests, and apps with their own clients, set these; nil to reset.
      attr_writer :s3_client

      attr_writer :presigner

      # The step's narration as spoken: the wording key's current text for
      # this account (config.narration_text; I18n by default), or nil.
      def text_for(step_definition, container: nil)
        key = step_definition["narration"]
        return nil if key.blank?

        text = Handrails.config.narration_text.call(key, container)
        text.blank? || text == key ? nil : text
      end

      # Voice every step that has narration and no recording yet. Base
      # wording only: an account's override is not voiced. dry_run counts
      # what would be made, and calls nothing.
      def generate!(definitions = Handrails::TourCatalog.load_source, dry_run: false, polly: nil, storage: nil,
                    log: $stdout)
        opts = settings or raise ArgumentError, "config.narration has no bucket"
        unless dry_run
          polly ||= client(:polly, opts)
          storage ||= @s3_client || client(:s3, opts)
        end
        made = skipped = chars = 0
        scripts(definitions).each do |label, text|
          raise ArgumentError, "#{label}: narration over #{MAX_CHARS} characters" if text.size > MAX_CHARS

          key = key_for(text, opts)
          if !dry_run && exists?(storage, opts[:bucket], key)
            skipped += 1
            next
          end
          chars += text.size
          made += 1
          log&.puts "#{dry_run ? 'would voice' : 'voicing'} #{label} (#{text.size} characters)"
          next if dry_run

          audio = polly.synthesize_speech(text: text, output_format: "mp3", voice_id: opts[:voice],
                                          engine: opts[:engine])
          storage.put_object(bucket: opts[:bucket], key: key, body: audio.audio_stream.read,
                             content_type: "audio/mpeg", cache_control: "public, max-age=31536000, immutable")
        end
        { made: made, skipped: skipped, characters: chars }
      end

      private

      def default_prefix
        Rails.application.class.module_parent_name.underscore
      end

      # [label, text] for every step with narration, in file order; a script
      # used twice is voiced once.
      def scripts(definitions)
        found = Array(definitions).flat_map do |tour|
          Array(tour["steps"]).filter_map do |step|
            text = text_for(step)
            ["#{tour['key']} / #{step['id']}", text] if text
          end
        end
        found.uniq { |_, text| text }
      end

      def presigner(opts)
        return @presigner if @presigner

        require "aws-sdk-s3"
        @presigners ||= {}
        @presigners[opts[:region]] ||= Aws::S3::Presigner.new(client: @s3_client || client(:s3, opts))
      end

      def exists?(storage, bucket, key)
        storage.head_object(bucket: bucket, key: key)
        true
      rescue StandardError => e
        raise unless e.class.name.end_with?("NotFound", "NoSuchKey")

        false
      end

      def client(kind, opts)
        gem_name = kind == :polly ? "aws-sdk-polly" : "aws-sdk-s3"
        begin
          require gem_name
        rescue LoadError
          raise LoadError, "Narration needs #{gem_name} in the app's Gemfile"
        end
        klass = kind == :polly ? Aws::Polly::Client : Aws::S3::Client
        klass.new(region: opts[:region])
      end
    end
  end
end
