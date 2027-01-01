import { describe, expect, it, vi } from 'vitest';
import { createPostFx } from '@/components/visual/postFx';

describe('createPostFx', () => {
  it('draws the plain picture on PCs without float colour buffers', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const post = createPostFx();
    const r = { render: vi.fn() };
    post.setTheme('dark');
    post.render(r as never, 'scene' as never, 'camera' as never);
    post.dispose();
    expect(post.antialias).toBe(true);
    expect(r.render).toHaveBeenCalledWith('scene', 'camera');
  });
});
