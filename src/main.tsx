import { render } from "preact";
import "./styles/theme.css";

function App() {
  return <div style={{ padding: 32, fontSize: 24 }}>SupahCAD</div>;
}

render(<App />, document.getElementById("app")!);
