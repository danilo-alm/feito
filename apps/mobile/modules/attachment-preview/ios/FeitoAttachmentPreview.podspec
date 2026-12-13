Pod::Spec.new do |s|
  s.name = 'FeitoAttachmentPreview'
  s.version = '1.0.0'
  s.summary = 'Quick Look previews for Feito attachments'
  s.homepage = 'https://github.com/danilo-alm/feito'
  s.license = { :type => 'AGPL-3.0' }
  s.author = 'Feito'
  s.source = { :git => 'https://github.com/danilo-alm/feito.git' }
  s.platform = :ios, '16.4'
  s.static_framework = true
  s.source_files = '*.swift'
  s.dependency 'ExpoModulesCore'
end
