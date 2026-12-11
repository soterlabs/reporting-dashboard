// Server-side password verifiers keyed by the deployment secret.
export const PASSWORD_VERIFIERS = {
  "spark": "80965dc08db58c24546a7206080d23db31be9dc21e60958d2203418f1152b24a",
  "grove": "664cca5accdcbf81a28e9298ab2bb4ce9a67868e1639a788f576ec5df895c79e",
  "obex": "f93d151d3d4f34f34e1d18ec11b5d834aaf9407221a1ad1998b53554f2d3adbf",
  "keel": "f457d3e3c876a7a48ac03110b3abb9afd9c20ce2ec6250948e599eb49ca3364a",
  "osero": "332888f8b86511a2f66abfcb0b574ff9291334b16da058674e5dd115141fbca2",
  "skybase": "cf17077304abd653a54e18ac5a6c322da84ebb2a38b42ef28a8f0b9ffcb7c22f",
  "all": "369bcfd428040ad513e68b2da32085428a2bb6e486a0dfd10131d6ce49b4461b"
} as const;
