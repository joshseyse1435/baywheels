# Adding to the scooter recordings

Lime only publishes where scooters are right now, so the history has to be recorded as it happens.
This repo does that on GitHub and keeps the result on the [`recordings`](../../tree/recordings) branch, where the format is explained.

## Run your own copy

1. Fork the repo.
2. Open the **Actions** tab of your fork, enable workflows, then enable **Record scooters**. GitHub leaves schedules off in forks until you do.
3. Your fork now saves its own counts to its own `recordings` branch. To make your copy of the site read them, change `REPO` in `app/js/scooters.js`.

You can also record on your own computer with Node 20 or later. This saves one snapshot, so run it every few minutes:

    node scripts/record.mjs data scooters

## Send your counts here

Yours are useful where ours have gaps. Check out the `recordings` branch in a second folder and merge into it:

    git worktree add ../recordings recordings
    node scripts/merge_recordings.mjs data/scooters ../recordings/scooters

That checks every row and only fills gaps, never changing what's already there. Commit the result and open a pull request **against the
`recordings` branch**. Say when and how you recorded it. Please send only counts you recorded yourself from Lime's San Francisco feed,
and never ids or exact positions of single scooters.

## What we don't collect here

Bay Wheels dock counts. [Lyft's data terms](https://baywheels-assets.s3.amazonaws.com/data-license-agreement.html) don't allow publishing its
data as a stand-alone dataset, so please don't send any. `node scripts/record.mjs data docks` saves them on your own computer.
