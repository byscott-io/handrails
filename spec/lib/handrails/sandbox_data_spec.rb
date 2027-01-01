# frozen_string_literal: true

require "rails_helper"
require "rake"

RSpec.describe Handrails::SandboxData do
  let(:account) { Account.create!(name: "Demo") }
  let(:user) { User.create!(name: "Visitor") }
  let(:now) { Time.zone.parse("2027-01-10 15:00") }

  def data_from(yaml)
    file = Tempfile.new(%w[sandbox .yml])
    file.write(yaml)
    file.close
    described_class.new(file.path)
  end

  it "links rows by ref, through has_many and belongs_to, and $user to the visitor" do
    refs = described_class.new.load!(container: account, user: user, now: now)

    jane = refs.fetch("jane")
    expect(jane.tags.map(&:name)).to contain_exactly("Youth", "First-time visitors")
    expect(Note.find_by!(person: jane).author).to eq(user)
  end

  it "reads relative dates and times, anchors included" do
    refs = described_class.new.load!(container: account, user: user, now: now)

    expect(refs.fetch("jane").joined_on).to eq(Date.new(2026, 12, 11)) # the anchor's -30d, as a date column
    expect(refs.fetch("sam").joined_on).to eq(Date.new(2026, 1, 10))
    expect(Note.find_by!(person: refs.fetch("jane")).created_at).to eq(Time.zone.parse("2027-01-07 09:30"))
    expect(Note.find_by!(person: refs.fetch("sam")).created_at).to eq(now - 2.hours)
  end

  it "puts every record in the sandbox's account unless the row names one" do
    described_class.new.load!(container: account, user: user, now: now)
    expect([Tag, Person, Note, Goal].map { |m| m.distinct.pluck(:account_id) }).to all(eq([account.id]))
  end

  it "names the row and the problem when the file is wrong" do
    errors = {
      "Person:\n  - name: A\n    tags: [nope]\n" => "Person #1: tags names ref nope, which is not defined above it",
      "Person:\n  - name: A\n    shoe_size: 9\n" => "Person #1: unknown attribute shoe_size",
      "Person:\n  - joined_on: -1d\n" => "Person #1: Name can't be blank",
      "Nonsense:\n  - name: A\n" => "Nonsense: no such model",
      "Tag:\n  - ref: a\n    name: A\n  - ref: a\n    name: B\n" => "Tag #2: ref a is already used"
    }
    errors.each do |yaml, message|
      expect { data_from(yaml).load!(container: account, user: user) }
        .to raise_error(Handrails::SandboxData::Error, message)
    end
  end

  it "has a fingerprint that changes with the file" do
    a = data_from("Tag:\n  - name: A\n")
    b = data_from("Tag:\n  - name: B\n")
    expect(a.fingerprint).to eq(data_from("Tag:\n  - name: A\n").fingerprint)
    expect(a.fingerprint).not_to eq(b.fingerprint)
  end

  it "is proved by rake handrails:sandbox:check, which leaves nothing behind" do
    Rails.application.load_tasks if Rake::Task.tasks.none? { |t| t.name == "handrails:sandbox:check" }
    task = Rake::Task["handrails:sandbox:check"]
    task.reenable
    expect { task.invoke }.to output(%r{db/sandbox\.yml loads: 4 named rows}).to_stdout
    expect([Account, Person, Tag].sum(&:count)).to eq(0)
  end
end
