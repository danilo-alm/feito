# Changelog

## [1.2.0](https://github.com/danilo-alm/feito/compare/v1.1.0...v1.2.0) (2026-12-26)


### What's New

* **i18n:** add Simplified Chinese and recognize Chinese task dates ([#80](https://github.com/danilo-alm/feito/issues/80)) ([2d0a979](https://github.com/danilo-alm/feito/commit/2d0a9797abbb950cb6ff1d14eb3df463f096b4ed))


### Fixes

* **i18n:** clarify task, account and sync messages across six locales ([#82](https://github.com/danilo-alm/feito/issues/82)) ([087fb11](https://github.com/danilo-alm/feito/commit/087fb118f61af5795bbfa9444d37086a48cbb4ed))

## [1.1.0](https://github.com/danilo-alm/feito/compare/v1.0.0...v1.1.0) (2026-12-26)


### What's New

* add an administration panel for accounts and limits ([#73](https://github.com/danilo-alm/feito/issues/73)) ([e07ed79](https://github.com/danilo-alm/feito/commit/e07ed79e9dcaee78209e574d1a9f136707b455ab))
* **auth:** renew active sessions on web, desktop and mobile ([#78](https://github.com/danilo-alm/feito/issues/78)) ([20d98ba](https://github.com/danilo-alm/feito/commit/20d98ba81c2d9ddc472e585af8bdf01d0b895b32))
* **board:** hide the project icon when adding a task to a column ([#64](https://github.com/danilo-alm/feito/issues/64)) ([c406431](https://github.com/danilo-alm/feito/commit/c4064313de2f8c8fbe0eb471c6f86213bd45dc98))
* check server compatibility by sync protocol instead of app version ([#71](https://github.com/danilo-alm/feito/issues/71)) ([0ba2872](https://github.com/danilo-alm/feito/commit/0ba28727147c504a3b168af32acd68b4ed2cd474))
* **desktop:** keep the sidebar toggle and history arrows in a fixed place ([#61](https://github.com/danilo-alm/feito/issues/61)) ([5f455a3](https://github.com/danilo-alm/feito/commit/5f455a35583e50ade2904fc5c7afcc655d1a0ed0))
* **desktop:** show update progress and keep downloading in the background ([#69](https://github.com/danilo-alm/feito/issues/69)) ([2f73c6b](https://github.com/danilo-alm/feito/commit/2f73c6be03470e170689e57beb12fbcb8c1faf96))
* drag tasks to the sidebar to move them ([#68](https://github.com/danilo-alm/feito/issues/68)) ([aa35a26](https://github.com/danilo-alm/feito/commit/aa35a26f3c10c5e3049c7426fe5d709a6a46b7a5))
* **tasks:** collapse long descriptions behind "Ver mais" ([#66](https://github.com/danilo-alm/feito/issues/66)) ([2237b7d](https://github.com/danilo-alm/feito/commit/2237b7dd7ccd3a77d18b75871a5251a3eaf8b968))
* use Broto as the desktop and mobile app icon ([#67](https://github.com/danilo-alm/feito/issues/67)) ([10b0ef8](https://github.com/danilo-alm/feito/commit/10b0ef8d145de3c1c8143f950a7920a04fd62821))


### Fixes

* **admin:** distinguish the default group from the background pattern ([#77](https://github.com/danilo-alm/feito/issues/77)) ([53c85b5](https://github.com/danilo-alm/feito/commit/53c85b5dfd03dd1a2eb762047556d1c6ae46f126))
* **attachments:** show the account file limit before the first upload ([#79](https://github.com/danilo-alm/feito/issues/79)) ([e5e001b](https://github.com/danilo-alm/feito/commit/e5e001bd94685b0b51d492494138f743b42675fe))
* call the task date "Data" everywhere ([#63](https://github.com/danilo-alm/feito/issues/63)) ([6d6c386](https://github.com/danilo-alm/feito/commit/6d6c38672ca321eae0e245ad0534b61a353a2e02))
* match the onboarding layout on every screen and keep the last step celebrating ([#74](https://github.com/danilo-alm/feito/issues/74)) ([52f8cd1](https://github.com/danilo-alm/feito/commit/52f8cd1d8ffd6b7c9f9e5153a795672299c23a41))
* **mobile:** center the free week message and drop its day buttons ([#65](https://github.com/danilo-alm/feito/issues/65)) ([275f41e](https://github.com/danilo-alm/feito/commit/275f41e0ca8e74c0b444e740ae1d1dee974f1b20))
* **mobile:** keep a dragged project visible past the end of its list ([#62](https://github.com/danilo-alm/feito/issues/62)) ([878f00a](https://github.com/danilo-alm/feito/commit/878f00a665952dd1e81f34436a1d6250d583f3f9))

## [1.0.0](https://github.com/danilo-alm/feito/compare/v0.17.0-beta...v1.0.0) (2026-12-19)


### What's New

* **mobile:** reopen the last page and smooth editing, reordering and boards on iOS ([#47](https://github.com/danilo-alm/feito/issues/47)) ([e677da0](https://github.com/danilo-alm/feito/commit/e677da028b2b87f9145fde89ad26587dc6a0cb8f))
* unify server connection settings and keep the queue when the address changes ([#49](https://github.com/danilo-alm/feito/issues/49)) ([98e512d](https://github.com/danilo-alm/feito/commit/98e512d0592765b8c103d80e21df8cf955785e8a))


### Fixes

* **mobile:** animate the mascot on the UI thread instead of re-rendering it ([#52](https://github.com/danilo-alm/feito/issues/52)) ([170cc9a](https://github.com/danilo-alm/feito/commit/170cc9a982d4760e9e50ae0ba2c570b1039c52bc))
* **mobile:** connect even when the previous account's logout never reached its server ([#51](https://github.com/danilo-alm/feito/issues/51)) ([f2723e7](https://github.com/danilo-alm/feito/commit/f2723e78965c849219db5fb4745cea387472d103))
* print operator messages in English ([#57](https://github.com/danilo-alm/feito/issues/57)) ([81ce698](https://github.com/danilo-alm/feito/commit/81ce698fc794c2b7376b2a2a1aa100850cefc571))


### Chores

* leave beta and release 1.0.0 ([#60](https://github.com/danilo-alm/feito/issues/60)) ([8daffc7](https://github.com/danilo-alm/feito/commit/8daffc7392f04aff258760be0cfefae5cd1dc087))

## [0.17.0-beta](https://github.com/danilo-alm/feito/compare/v0.16.0-beta...v0.17.0-beta) (2026-12-16)


### What's New

* fade the page in when switching tabs, in the app and the web ([#33](https://github.com/danilo-alm/feito/issues/33)) ([99cb5c9](https://github.com/danilo-alm/feito/commit/99cb5c9153f7f8d395f6e135753ee4b58fcdd302))
* **landing:** serve the landing from the VPS and open the web app without an account ([#41](https://github.com/danilo-alm/feito/issues/41)) ([404e9e6](https://github.com/danilo-alm/feito/commit/404e9e6657778b743e32ad284c6b70f63ccb0569))
* mascots brake on a throw and float down on their own parachute ([#37](https://github.com/danilo-alm/feito/issues/37)) ([9ab540d](https://github.com/danilo-alm/feito/commit/9ab540d916be792fbb3ff31a738005ea6c9cd420))
* **mobile:** Concluídas with summary and postponed tasks, and subtasks under their task ([#32](https://github.com/danilo-alm/feito/issues/32)) ([406d685](https://github.com/danilo-alm/feito/commit/406d685cef6747bac63dc106cef786478fa91b09))
* **mobile:** date sheet follows the finger with a spring, and the detail sheet dips when a scroll hits the top ([#38](https://github.com/danilo-alm/feito/issues/38)) ([4df9f1b](https://github.com/danilo-alm/feito/commit/4df9f1b5466756743d09ce33d950dd90f0795f48))
* **mobile:** iOS screens and sections, smoother sheets and gestures ([#27](https://github.com/danilo-alm/feito/issues/27)) ([b46b2d6](https://github.com/danilo-alm/feito/commit/b46b2d6162247f5bdad957eaad0c0415c6a2e739))
* simpler MCP settings, and native time and repeat sheets on iOS ([#36](https://github.com/danilo-alm/feito/issues/36)) ([b5806d7](https://github.com/danilo-alm/feito/commit/b5806d70ed1734f98d5e59413ec11190ae031382))
* **ui:** call the planned date "Data" and the deadline "Prazo" ([#30](https://github.com/danilo-alm/feito/issues/30)) ([df19d59](https://github.com/danilo-alm/feito/commit/df19d59787c1e0b10118c3294a84115c90b85fe1))
* **ui:** phone web follows the iOS app design ([#28](https://github.com/danilo-alm/feito/issues/28)) ([2145c96](https://github.com/danilo-alm/feito/commit/2145c9628eebd09b854fbdfd4bda019a17a3d74e))
* **ui:** repeat lives only in the date popover of the desktop task detail ([#39](https://github.com/danilo-alm/feito/issues/39)) ([1d20798](https://github.com/danilo-alm/feito/commit/1d207988962b1f2963e25b0972984ad0e4fccd56))
* **ui:** simpler Upcoming without the weekly pace, showing only days with tasks ([#35](https://github.com/danilo-alm/feito/issues/35)) ([a88b301](https://github.com/danilo-alm/feito/commit/a88b301d04030b6b03a7b1b88b754730779fab68))


### Fixes

* **landing:** prepare entrances ahead and keep scrolling light ([#42](https://github.com/danilo-alm/feito/issues/42)) ([ac93d96](https://github.com/danilo-alm/feito/commit/ac93d9687a6efbaed1185bda95fb1f1e98cc9a10))
* **mobile:** show the empty-state art as the screen slides in ([#29](https://github.com/danilo-alm/feito/issues/29)) ([ddf747f](https://github.com/danilo-alm/feito/commit/ddf747f0bf2f2417a3197ed7fee9521f55952f4b))
* smoother board swipes, pinned column headers in the app, no stray refresh spinner ([#34](https://github.com/danilo-alm/feito/issues/34)) ([b41d127](https://github.com/danilo-alm/feito/commit/b41d1270a46ae2d98bd8076685b5ba41fd4cdb2d))
* **ui:** align the task sheet title with its checkbox and the markdown toolbar with the description ([#40](https://github.com/danilo-alm/feito/issues/40)) ([aa51244](https://github.com/danilo-alm/feito/commit/aa5124413fcc85aff1b61cb70df25fd848c15c7f))

## [0.16.0-beta](https://github.com/danilo-alm/feito/compare/v0.15.0-beta...v0.16.0-beta) (2026-12-13)


### What's New

* **mobile:** add Expo iOS app and share client logic with web ([#26](https://github.com/danilo-alm/feito/issues/26)) ([b4c7465](https://github.com/danilo-alm/feito/commit/b4c746505fc1f598afad752ccbfe44ee006c4d7a))
* **ui:** Literata for the cozy titles in place of Fraunces ([#24](https://github.com/danilo-alm/feito/issues/24)) ([476384f](https://github.com/danilo-alm/feito/commit/476384fa545fe0cd839a3c79fabcfb4d57d620c1))


### Fixes

* **ui:** let the mascot walk on the ground ([#21](https://github.com/danilo-alm/feito/issues/21)) ([46e6189](https://github.com/danilo-alm/feito/commit/46e618902fb03be40f766ec425d5e3d5cb3aaee1))
* **ui:** mascot throw follows the release speed ([#25](https://github.com/danilo-alm/feito/issues/25)) ([385d1cb](https://github.com/danilo-alm/feito/commit/385d1cbc896dd4955b6b610f8cf74133904618e5))

## [0.15.0-beta](https://github.com/danilo-alm/feito/compare/v0.14.0-beta...v0.15.0-beta) (2026-12-13)


### What's New

* **ops:** publish Prometheus metrics behind the metrics profile ([#16](https://github.com/danilo-alm/feito/issues/16)) ([a904038](https://github.com/danilo-alm/feito/commit/a904038a9737db4ce1dce50f78b61206db97eac2))
* **sync:** show a no-connection illustration when the server does not respond ([#9](https://github.com/danilo-alm/feito/issues/9)) ([36b004b](https://github.com/danilo-alm/feito/commit/36b004bec6c4d5d56056b1ddffc62811f7fd20fc))
* **update:** show versions and change type, and let Not now hide the notice ([#10](https://github.com/danilo-alm/feito/issues/10)) ([c1b3b68](https://github.com/danilo-alm/feito/commit/c1b3b6869ff575cbabca52a7d42c172d97aac0ad))


### Fixes

* **compose:** check Postgres and Garage health every 30s after startup ([#18](https://github.com/danilo-alm/feito/issues/18)) ([c708ed3](https://github.com/danilo-alm/feito/commit/c708ed377e807f428b8b5635216239420a478a36))
* **desktop:** hide the layout label at the same width for every layout ([#11](https://github.com/danilo-alm/feito/issues/11)) ([5abdc5b](https://github.com/danilo-alm/feito/commit/5abdc5b1932683dd726a7b5a93dc57bd5b6af775))
* **export:** read only the exported project ([#20](https://github.com/danilo-alm/feito/issues/20)) ([e44ba94](https://github.com/danilo-alm/feito/commit/e44ba94d99d5eb62040cc85922747ab0b7adffed))
* **landing:** keep the demo above the on-screen keyboard ([#13](https://github.com/danilo-alm/feito/issues/13)) ([575bd7e](https://github.com/danilo-alm/feito/commit/575bd7e58ede8d0f37fe2a4a93a427fd78f71511))
* **ops:** reach metrics upstreams by feito-* aliases ([#19](https://github.com/danilo-alm/feito/issues/19)) ([038b37f](https://github.com/danilo-alm/feito/commit/038b37f0933894b1e47cf3fb63347a4b227e3a12))

## [0.14.0-beta](https://github.com/danilo-alm/feito/compare/v0.13.0-beta...v0.14.0-beta) (2026-12-13)


### What's New

* **backup:** back up the database and attachments to R2 with Restic ([3fc2e57](https://github.com/danilo-alm/feito/commit/3fc2e576e0a3e3b4877691966e30dff5ab0ee834))
* **backup:** ping a healthcheck URL on each run ([7bf2c00](https://github.com/danilo-alm/feito/commit/7bf2c00a5a4f04e494a0a6c88a441d129be1b1e2))
* **deploy:** let the production Caddy run behind another proxy ([abb0225](https://github.com/danilo-alm/feito/commit/abb02257c057105cd2de8be12e946b7f66292ea5))
* **deploy:** pin the production images with FEITO_VERSION ([29c1896](https://github.com/danilo-alm/feito/commit/29c1896b24b2c2ef2bda61f46211eb89566343e0))
* **landing:** read the offered version from GitHub when the page opens ([b31b78c](https://github.com/danilo-alm/feito/commit/b31b78c81858195d95f3eca171a2d6905918317a))
* **projects:** delete projects together with their tasks ([16a489d](https://github.com/danilo-alm/feito/commit/16a489d8aef08ef803f4382c795608dfc94d63d8))


### Fixes

* **deploy:** serve plain HTTP on a single port behind another proxy ([2c48fd7](https://github.com/danilo-alm/feito/commit/2c48fd720e7d4436dfdf7e480da790dc553ed4f3))
* **desktop:** stop the window from stretching vertically past the top on macOS ([ae169aa](https://github.com/danilo-alm/feito/commit/ae169aa250f9d8134910cd8ca86e793c2d6499a3))
