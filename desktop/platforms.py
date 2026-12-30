"""Browser-compatible routes on top of the shipped v5.1 CLI source."""
def write_routes(source, target):
    data=source.read_text()
    start="const providers = ["
    assert data.count(start)==1
    data=data.replace(start,start+r"""
  ['pnas', /\bpnas\b|proceedings of (?:the )?national academy of sciences|美国国家科学院院刊/i, /^www\.pnas\.org$/],""")
    data=data.replace('nature journals|nature publishing','^nature$|nature journals|nature publishing')
    target.write_text(data)
