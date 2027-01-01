# frozen_string_literal: true

require "rails_helper"

# The engine's own messages in every language (#872), with the same keys and
# placeholders as English, since a gap would otherwise fall back unnoticed.
RSpec.describe "Handrails locale parity" do # rubocop:disable RSpec/DescribeClass
  def flat(hash, prefix = nil, out = {})
    hash.each do |k, v|
      key = prefix ? "#{prefix}.#{k}" : k.to_s
      v.is_a?(Hash) ? flat(v, key, out) : out[key] = v
    end
    out
  end

  # From the engine root, so the suite also passes when CI runs it against
  # the built gem rather than this checkout.
  def load_locale(lang)
    flat(YAML.safe_load_file(Handrails::Engine.root.join("config/locales/handrails.#{lang}.yml")).fetch(lang))
  end

  %w[es fr].each do |lang|
    it "#{lang} has the English keys and placeholders" do
      en = load_locale("en")
      tr = load_locale(lang)

      expect(tr.keys.sort).to eq(en.keys.sort)
      expect(en.keys.reject { |k| tr[k].scan(/%\{\w+\}/).sort == en[k].scan(/%\{\w+\}/).sort }).to be_empty
    end
  end

  it "is what I18n serves" do
    expect(I18n.t("handrails.errors.sandbox_gone", locale: :es)).to eq("Esta demo ha vencido")
  end
end
