import { Component, type ComponentChildren } from 'preact';
import { Button, Stop } from '../../ui/bits';

/** Catches a screen that breaks on what it was given, for instance a damaged stored review. */
export class Guard extends Component<{ children: ComponentChildren; title: string; text: string; again: string; onAgain: () => void }, { broken: boolean }> {
  override state = { broken: false };
  override componentDidCatch(error: unknown): void {
    console.error(error);
    this.setState({ broken: true });
  }
  override render() {
    const { children, title, text, again, onAgain } = this.props;
    if (!this.state.broken) return children;
    return <Stop icon="kopuk" title={title} text={text}><Button onClick={() => { this.setState({ broken: false }); onAgain(); }}>{again}</Button></Stop>;
  }
}
