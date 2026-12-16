# Changelog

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
