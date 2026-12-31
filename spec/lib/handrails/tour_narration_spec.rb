# frozen_string_literal: true

require "rails_helper"

# Demo narration: voiced once by the rake task to a path made from the words,
# found again from the words alone, and offered to the browser as a signed
# link.
RSpec.describe Handrails::TourNarration do
  let(:settings) { { bucket: "narration-bucket", prefix: "dummy", voice: "Joanna", engine: "neural" } }
  let(:definitions) do
    [{ "key" => "goals", "title" => "handrails.errors.not_allowed", "steps" => [
      { "id" => "a", "title" => "handrails.errors.not_deleted", "narration" => "handrails.errors.not_deleted" },
      { "id" => "b", "title" => "handrails.errors.not_deleted" },
      { "id" => "c", "title" => "handrails.errors.not_deleted", "narration" => "handrails.errors.not_deleted" }
    ] }]
  end
  let(:presigner) do
    Class.new do
      def presigned_url(_operation, bucket:, key:, expires_in:) = "https://signed/#{bucket}/#{key}?ttl=#{expires_in}"
    end.new
  end
  let(:words) { I18n.t("handrails.errors.not_deleted") }

  before do
    Handrails.config.narration = settings
    described_class.presigner = presigner
  end

  after do
    Handrails.config.narration = nil
    described_class.presigner = nil
  end

  it "keeps a recording at a path made from the voice and the words" do
    key = described_class.key_for(words)
    expect(key).to eq("dummy/Joanna-neural/#{Digest::SHA256.hexdigest(words)}.mp3")
    expect(described_class.key_for("#{words}!")).not_to eq(key)
  end

  it "gives a step a signed link to its narration, and nothing without settings or narration" do
    step = Handrails::TourStep.new(key: "a", definition: definitions[0]["steps"][0].except("id"))
    expect(step.as_step["narrationUrl"]).to eq("https://signed/narration-bucket/#{described_class.key_for(words)}?ttl=10800")

    plain = Handrails::TourStep.new(key: "b", definition: { "title" => "handrails.errors.not_deleted" })
    expect(plain.as_step).not_to have_key("narrationUrl")

    Handrails.config.narration = nil
    expect(step.as_step).not_to have_key("narrationUrl")
  end

  describe "generate!" do
    let(:polly) do
      Class.new do
        attr_reader :spoken

        def synthesize_speech(text:, **)
          (@spoken ||= []) << text
          Struct.new(:audio_stream).new(StringIO.new("mp3:#{text}"))
        end
      end.new
    end
    let(:s3) do
      not_found = Class.new(StandardError) { def self.name = "Aws::S3::Errors::NotFound" }
      Class.new do
        attr_reader :objects

        define_method(:initialize) { @objects = {} }
        define_method(:head_object) { |key:, **| @objects.key?(key) || raise(not_found) }
        def put_object(key:, body:, **) = (@objects[key] = body)
      end.new
    end

    it "voices each script once, and nothing on a second run" do
      first = described_class.generate!(definitions, polly: polly, storage: s3, log: nil)
      expect(first).to eq(made: 1, skipped: 0, characters: words.size)
      expect(s3.objects).to eq(described_class.key_for(words) => "mp3:#{words}")

      second = described_class.generate!(definitions, polly: polly, storage: s3, log: nil)
      expect(second).to include(made: 0, skipped: 1)
      expect(polly.spoken).to eq([words])
    end

    it "counts without calling AWS on a dry run" do
      expect(described_class.generate!(definitions, dry_run: true,
                                                    log: nil)).to eq(made: 1, skipped: 0, characters: words.size)
    end
  end

  it "checks that narration has wording" do
    bad = [{ "key" => "x", "title" => "handrails.errors.not_allowed",
             "steps" => [{ "id" => "a", "narration" => "tours.nope.narration" }] }]
    expect(Handrails::TourCatalog.check(bad)).to eq(['x / a narration: no wording for "tours.nope.narration"'])
  end
end
