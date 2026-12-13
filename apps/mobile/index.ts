import "./src/platform";
// The device's storage and sounds, before any shared code reads a choice.
import "./src/data/device-storage";
import "./src/data/ambience-events";
import { registerRootComponent } from "expo";
import App from "./App";

registerRootComponent(App);
