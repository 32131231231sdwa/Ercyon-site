// Общий виджет Sveltia и резервной панели Decap. Запись публикует сама CMS.
(() => {
  const { CMS, createClass, h } = window;
  const editorURL = new URL('atlas.html', document.currentScript.src);
  const requested = new URLSearchParams(location.search).get('atlas');
  editorURL.searchParams.set('embed', '1');
  if (requested) editorURL.searchParams.set('map', requested);
  const Control = createClass({
    getInitialState() { return { changed: false }; },
    componentDidMount() {
      window.addEventListener('message', this.receive);
      if (requested) this.open();
    },
    componentWillUnmount() {
      window.removeEventListener('message', this.receive);
      this.dialog?.remove();
    },
    open() {
      if (this.dialog) return;
      const dialog = this.dialog = document.createElement('dialog');
      dialog.setAttribute('aria-label', 'Редактор карт');
      dialog.style.cssText = 'position:fixed;inset:0;width:100vw;height:100dvh;max-width:none;max-height:none;padding:0;border:0;margin:0;background:#102b25';
      const frame = this.frame = document.createElement('iframe');
      frame.title = 'Редактор карт';
      frame.style.cssText = 'display:block;width:100%;height:100%;border:0';
      frame.src = editorURL.href;
      dialog.append(frame);
      dialog.onclose = () => { dialog.remove(); this.frame = this.dialog = null; };
      document.body.append(dialog);
      dialog.showModal();
      if (requested) history.replaceState(history.state, '', location.pathname + location.hash);
    },
    receive(event) {
      if (!this.frame || event.origin !== location.origin || event.source !== this.frame.contentWindow) return;
      const { type, value } = event.data || {};
      if (type === 'atlas-ready') {
        this.original = this.props.value || '{}';
        event.source.postMessage({type: 'atlas-init', value: this.original}, location.origin);
      } else if (type === 'atlas-cancel') {
        this.dialog.close();
      } else if (type === 'atlas-apply' && typeof value === 'string') {
        if ((this.props.value || '{}') !== this.original) {
          event.source.postMessage({type: 'atlas-conflict'}, location.origin);
          return;
        }
        this.props.onChange(value);
        this.setState({ changed: true });
        this.dialog.close();
      }
    },
    render() {
      return h('div', null, h('button', {type:'button', onClick:this.open, id:this.props.forID,
        style:{background:'#184639',color:'white',padding:'12px 20px',borderRadius:8,border:0,cursor:'pointer'}
      }, 'Открыть редактор карт'), this.state.changed && h('p', {role:'status'}, 'Правки применены. Для публикации нажмите «Сохранить».'));
    },
  });
  CMS.registerWidget('atlas', Control);
  CMS.init();
})();
