# Security policy

**English** | [Português (Brasil)](SECURITY.pt-br.md)

## Supported versions

Feito is in beta. Security fixes go into the [latest release](https://github.com/danilo-alm/feito/releases) only, for the web app, the desktop and mobile apps, and the Docker images. Please confirm that the problem still happens on the latest release before reporting it.

## Reporting a vulnerability

Don't open a public issue, discussion, or pull request for a vulnerability. Report it privately through GitHub's [private vulnerability reporting](https://github.com/danilo-alm/feito/security/advisories/new) form.

Include in the report:

- the affected part: web app, API, desktop app, mobile app, Docker images, backup, or CI;
- the version or commit;
- the steps to reproduce it, or a proof of concept;
- the impact you expect, such as data exposed across accounts or a bypassed authentication.

Use synthetic data only. Never send real tasks, passwords, keys, or environment files.

## What to expect

The maintainer aims to reply within 14 days, keeps you informed while the fix is prepared, and credits you in the published advisory unless you prefer otherwise. Please don't disclose the problem publicly until a fixed release is available.

## Scope

Reports are especially welcome about account and tenant isolation, authentication and sessions, envelope encryption and key handling, public sharing links, sync between the apps and a server, attachment storage, and local data on desktop and mobile.

Out of scope: installations that go against the documented setup (for example, secrets kept inside the checkout or the app served without HTTPS), and vulnerabilities in dependencies that cannot be exploited through Feito. Report those to the dependency's own project.
