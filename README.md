# The Meeting of the Waters

In 2017, Peter Conridge and a friend followed the River Exe through his native
Devon. [*The Meeting of the Waters*](https://peterconridge.co.uk/) tells the
story of their journey in words and photographs.

The [complete web edition](site/) includes all 18 chapters, photographs,
references and illustrations. To read it locally, use the Node.js version in
[.nvmrc](.nvmrc), run `npm run preview` and open <http://127.0.0.1:4321/>.
The preview checks the reviewed files before serving them. It needs no build
or dependency installation.

Swipe left to turn the page and right to go back. You can also use the
arrow keys, the page buttons or a horizontal trackpad gesture. Each section
has its own page count, which adjusts to the size of your screen.

The cover offers **Continue** to return to your last page. If the screen
size changes, the reader finds the same passage. Your place is saved in
this browser on this device. Choose a section from **Contents** to start
it from the beginning.

The Astro sample is a test fixture. `npm run build` regenerates that fixture
in `build/preview/` and leaves the book untouched. Any change to the approved
[edition digest](scripts/static-edition.mjs) needs a separate owner review.

## Publishing

GitHub Actions runs **Book checks** on pull requests and pushes. After a
successful push check on protected `main`, the production job confirms that
the revision is still current and publishes only `site/` to the Cloudflare
Worker `peter-conridge-reader`. It checks the book, photographs, redirects
and missing pages at [peterconridge.co.uk](https://peterconridge.co.uk/)
and [www.peterconridge.co.uk](https://www.peterconridge.co.uk/).

If a release fails, inspect the active Worker version and both sites first.
For a confirmed regression, pause publishing and wait for any running job
to finish. Confirm that the affected version is still active before restoring
the last good version in Cloudflare. Recheck both sites, revert the change
through a pull request and resume publishing after **Book checks** passes.

## Rights

The web edition is intended for free personal reading. The respective rights
holders reserve all other rights, including commercial use and redistribution,
except where permitted by law.

This notice grants no software licence. The [fonts](public/fonts) and other
dependencies retain their own licences.
