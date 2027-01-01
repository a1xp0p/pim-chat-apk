import Foundation

final class Mock: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        let reply: JSON = ["token":"test","users":["alice","bob"],"groups":["team":["name":"Группа"]],
                           "read":JSON(),"messages":[],"cursor":0,"rows":[]]
        let response = HTTPURLResponse(url:request.url!,statusCode:200,httpVersion:nil,headerFields:nil)!
        client?.urlProtocol(self,didReceive:response,cacheStoragePolicy:.notAllowed)
        client?.urlProtocol(self,didLoad:try! JSONSerialization.data(withJSONObject:reply))
        client?.urlProtocolDidFinishLoading(self)
    }
}
