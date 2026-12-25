# Pictures without Orca

`tree.mjs` renders the scenarios of `src/panel.check.ts` in Orca's own panel runtime and prints what Orca would
draw; `draw.mjs` turns one of them into a web page that imitates Orca's controls. It needs a checkout of
[Orca](https://github.com/stablyai/orca) (`$ORCA` below):

```sh
ORCA_PLUGIN_TEST_ROOT=$PWD node --import file://$ORCA/resources/plugins/declarative/orca-test-register.mjs tools/tree.mjs > /tmp/tree.json
node tools/draw.mjs /tmp/tree.json /tmp/panel.html 'with Robosled' dark
```

With Orca installed, `orca plugin shot . --scenario 'with Robosled' --theme dark` takes the real picture.
